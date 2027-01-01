import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import {
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../../assets/assetResolver';
import type { SceneAtmosphere, SceneLight, SceneTheme } from '../../core/schema/modSchema';
import { withBasePath } from '../../platform/basePath';
import { AtmosphereParticles } from './AtmosphereParticles';
import type { WeatherGroundUniforms } from './NativeMaterialSystem';
import { buildTerrainHeightField, type TerrainHeightField } from './TerrainGrid';
import { WeatherGroundDecals } from './WeatherGroundDecals';
import { getBrushTile } from './PaintedSurfaces';
import { buildLanterns, type SceneFixtures } from './Lanterns';
import { disposeObjectSubtree, loadSkyboxCubemap, trackPendingAsset } from '../core/AssetCache';
import type { EngineCore } from '../core/EngineCore';
import { GRAPHICS_PROFILES } from '../core/graphicsQuality';
import type { PostProcessingPipeline } from '../core/PostProcessingPipeline';
import type { GraphicsQuality, Jyx2SceneMeta, SceneAtmosphereOverrides } from '../core/types';

/**
 * Decodes Unity RenderSettings ambient hex exported by ColorUtility.ToHtmlStringRGB
 * from a Linear-space project directly as Linear RGB without double-gamma darkening.
 */
export function parseUnityLinearAmbientHex(hex: string): THREE.Color {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (clean.length === 6 && /^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
  }
  return new THREE.Color().setRGB(0.212, 0.227, 0.259, THREE.LinearSRGBColorSpace);
}

export interface ThemeAtmospherePreset {
  sunElevation: number;
  sunAzimuth: number;
  sunColor: string;
  sunIntensity: number;
  skyColor: string;
  groundColor: string;
  hemiIntensity: number;
  fogColor: string;
  mountainFarColor: string;
  mountainNearColor: string;
  skirtGroundColor: string;
  gradeTint: string;
  turbidity: number;
  rayleigh: number;
  particleMode: 'motes' | 'blossom' | 'snow' | 'firefly' | 'embers';
  isNight: boolean;
}

export const THEME_PRESETS: Record<SceneTheme, ThemeAtmospherePreset> = {
  village: {
    sunElevation: 41,
    sunAzimuth: 145,
    sunColor: '#FFEBC9',
    sunIntensity: 1.32,
    skyColor: '#8dc1ea',
    groundColor: '#2c311f',
    hemiIntensity: 1.25,
    fogColor: '#b7ced6',
    mountainFarColor: '#7ca0b8',
    mountainNearColor: '#48665e',
    skirtGroundColor: '#66762a',
    gradeTint: '#fffef8',
    turbidity: 4.5,
    rayleigh: 1.5,
    particleMode: 'motes',
    isNight: false,
  },
  bamboo: {
    sunElevation: 38,
    sunAzimuth: 125,
    sunColor: '#E9F6D4',
    sunIntensity: 1.28,
    skyColor: '#88b8a8',
    groundColor: '#243422',
    hemiIntensity: 1.22,
    fogColor: '#9dc2b3',
    mountainFarColor: '#6f9b8d',
    mountainNearColor: '#2d5144',
    skirtGroundColor: '#567230',
    gradeTint: '#f7fff4',
    turbidity: 6.0,
    rayleigh: 1.9,
    particleMode: 'motes',
    isNight: false,
  },
  manor: {
    sunElevation: 33,
    sunAzimuth: 160,
    sunColor: '#FFE3BD',
    sunIntensity: 1.26,
    skyColor: '#9bb6d2',
    groundColor: '#363029',
    hemiIntensity: 1.15,
    fogColor: '#c3b8b0',
    mountainFarColor: '#8d9cb4',
    mountainNearColor: '#545b70',
    skirtGroundColor: '#5c6638',
    gradeTint: '#fff8ef',
    turbidity: 5.5,
    rayleigh: 1.7,
    particleMode: 'blossom',
    isNight: false,
  },
  world: {
    sunElevation: 48,
    sunAzimuth: 138,
    sunColor: '#FFF4E1',
    sunIntensity: 1.32,
    skyColor: '#8bc1eb',
    groundColor: '#2e3820',
    hemiIntensity: 1.35,
    fogColor: '#8bc1eb',
    mountainFarColor: '#7ca8cc',
    mountainNearColor: '#48717a',
    skirtGroundColor: '#66762a',
    gradeTint: '#ffffff',
    turbidity: 3.8,
    rayleigh: 1.35,
    particleMode: 'motes',
    isNight: false,
  },
  snow: {
    sunElevation: 35,
    sunAzimuth: 140,
    sunColor: '#EFF7FF',
    sunIntensity: 1.18,
    skyColor: '#b7cedc',
    groundColor: '#546672',
    hemiIntensity: 1.28,
    fogColor: '#cbdbe5',
    mountainFarColor: '#9eb6c7',
    mountainNearColor: '#678094',
    skirtGroundColor: '#9db1be',
    gradeTint: '#f5fbff',
    turbidity: 2.4,
    rayleigh: 1.1,
    particleMode: 'snow',
    isNight: false,
  },
  night_inn: {
    sunElevation: 16,
    sunAzimuth: 165,
    sunColor: '#8ba8e0',
    sunIntensity: 0.85,
    skyColor: '#253352',
    groundColor: '#1d1714',
    hemiIntensity: 0.95,
    fogColor: '#1d2638',
    mountainFarColor: '#222d44',
    mountainNearColor: '#161e2e',
    skirtGroundColor: '#2a3320',
    gradeTint: '#ffe3c4',
    turbidity: 9.0,
    rayleigh: 2.4,
    particleMode: 'firefly',
    isNight: true,
  },
  altar: {
    sunElevation: 18,
    sunAzimuth: 190,
    sunColor: '#ffaa78',
    sunIntensity: 0.95,
    skyColor: '#3b243f',
    groundColor: '#22161c',
    hemiIntensity: 0.9,
    fogColor: '#26182c',
    mountainFarColor: '#36213f',
    mountainNearColor: '#221329',
    skirtGroundColor: '#2e2420',
    gradeTint: '#ffe4cc',
    turbidity: 10.0,
    rayleigh: 2.8,
    particleMode: 'embers',
    isNight: true,
  },
};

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

interface LightingContext {
  isWorldMap?: boolean;
  fitGroundShadows?: boolean;
  isEnclosedCave?: boolean;
  hasPointLight?: boolean;
  sceneMeta?: Jyx2SceneMeta | null;
  center?: THREE.Vector3;
  overrides?: SceneAtmosphereOverrides;
  fixtures?: SceneFixtures;
  terrainMeshes?: THREE.Mesh[];
  terrainHeightField?: TerrainHeightField | null;
  groundFoliageMaterials?: THREE.Material[];
}

/**
 * Project the four ground intersections into directional-light space. Return a
 * square half extent including the shadow-edge fade. Keep the authored volume
 * for a horizon shot, wide view or a camera below the focus plane.
 * 'out' is both the scratch ray and the final light-space centre offset.
 */
export function fitGroundShadow(
  camera: THREE.PerspectiveCamera, focus: THREE.Vector3,
  right: THREE.Vector3, up: THREE.Vector3, base: number, out: THREE.Vector3,
): number {
  const height = camera.position.y - focus.y;
  if (height <= .01) return 0;
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (let x = -1; x <= 1; x += 2) {
    for (let y = -1; y <= 1; y += 2) {
      out.set(x, y, 0).applyMatrix4(camera.projectionMatrixInverse).applyQuaternion(camera.quaternion);
      if (out.y >= -1e-5) return 0;
      out.multiplyScalar(-height / out.y).add(camera.position).sub(focus);
      const u = right.dot(out), v = up.dot(out);
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, v);
      y1 = Math.max(y1, v);
    }
  }
  const d = Math.max(18, 2 * Math.ceil(Math.max(x1 - x0, y1 - y0) / (4 * .72)));
  if (d >= base) return 0;
  out.set((x1 + x0) * .5, (y1 + y0) * .5, 0);
  return d;
}

let softShadowFadeInstalled = false;

/**
 * Idempotently patches Three.js directional `getShadow()` so shadow frustum borders
 * fade smoothly over the outer 14% margin instead of showing a hard rectangular cutoff (#1575).
 */
export function installSoftShadowEdgeFade(): void {
  if (softShadowFadeInstalled) return;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!chunk || chunk.includes('jyxEdgeFade')) {
    softShadowFadeInstalled = true;
    return;
  }
  const needle = 'return mix( 1.0, shadow, shadowIntensity );';
  if (!chunk.includes(needle)) return;
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(
    needle,
    `vec2 jyxEdgeDist = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
\t\tfloat jyxEdgeFade = smoothstep( 0.0, 0.14, min( jyxEdgeDist.x, jyxEdgeDist.y ) );
\t\tshadow = mix( 1.0, shadow, jyxEdgeFade );
\t\treturn mix( 1.0, shadow, shadowIntensity );`
  );
  softShadowFadeInstalled = true;
}

export class EnvironmentRig {
  private core: EngineCore;
  private post: PostProcessingPipeline;
  private root = new THREE.Group();
  private sky: Sky;
  private skyScene = new THREE.Scene();
  private iblDome: THREE.Mesh;
  private sunLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private pointLightsGroup = new THREE.Group();
  private customLightsGroup = new THREE.Group();
  private customLightHandles = new Map<
    string,
    {
      def: SceneLight;
      light: THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight;
      target?: THREE.Object3D;
    }
  >();
  private propLights: THREE.PointLight[] = [];
  private lantern?: THREE.PointLight;
  private lanterns?: ReturnType<typeof buildLanterns>;
  private lightFocus = new THREE.Vector3(Infinity, Infinity, Infinity);
  private horizonGroup = new THREE.Group();
  private particles = new AtmosphereParticles();
  private secondaryParticles = new AtmosphereParticles(48271);
  private groundDecals = new WeatherGroundDecals(31991);
  private secondaryGroundDecals = new WeatherGroundDecals(61511);
  private activeTerrainMeshes: THREE.Mesh[] = [];
  private activeGroundFoliageMaterials: THREE.Material[] = [];
  private lastHideGroundFoliage = false;
  private ownedHeightField: TerrainHeightField | null = null;
  private groundTextureKey = '';
  private groundTextureSeq = 0;
  private ownedGroundTexture: THREE.Texture | null = null;
  private lastGroundCover = 0;
  private lastGroundTileScale = 0.18;
  private lastGroundTint = '#ffffff';
  private windTime = 0;

  private sunDir = new THREE.Vector3(0.45, 0.75, 0.45).normalize();
  private sunOffset = new THREE.Vector3(24, 38, 22);
  private fillOffset = new THREE.Vector3(-28, 22, -24);
  private skyColor = new THREE.Color();
  private shadowHalfExtent = 34;
  private baseShadowHalfExtent = 34;
  private currentQuality: GraphicsQuality = 'high';
  private isWorldMapScene = false;
  private currentTheme: SceneTheme = 'village';
  private activePreset: ThemeAtmospherePreset = THEME_PRESETS.village;
  private context: LightingContext = {};
  private defaults?: Required<SceneAtmosphere>;
  private nativeFog: THREE.Fog | THREE.FogExp2 | null = null;
  private nativeAmbient = new THREE.Color();
  private secondaryDirection = false;
  private airTint = new THREE.Color();
  private windStrength = 1.0;

  // Scratch vectors for texel-snapping shadow frustum to avoid shadow edge shimmer
  private shadowOffset = new THREE.Vector3();
  private snapRight = new THREE.Vector3();
  private snapUp = new THREE.Vector3();
  private snappedFocus = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);
  private fallbackUp = new THREE.Vector3(0, 0, 1);

  constructor(core: EngineCore, post: PostProcessingPipeline) {
    installSoftShadowEdgeFade();
    this.core = core;
    this.post = post;
    this.root.name = 'NativeEnvironmentRig';
    this.core.scene.add(this.root);

    this.sky = new Sky();
    this.sky.scale.setScalar(1800);
    this.root.add(this.sky);

    this.iblDome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          uSkyTop: { value: new THREE.Color('#6ba6d9') },
          uSkyHorizon: { value: new THREE.Color('#b8d4e6') },
          uGround: { value: new THREE.Color('#2c311f') },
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
          varying vec3 vDir;
          void main() {
            float y = vDir.y;
            vec3 col = y >= 0.0
              ? mix(uSkyHorizon, uSkyTop, pow(max(0.0001, clamp(y, 0.0, 1.0)), 0.55))
              : mix(uSkyHorizon * 0.78, uGround, pow(max(0.0001, clamp(-y, 0.0, 1.0)), 0.5));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.skyScene.add(this.iblDome);

    this.hemiLight = new THREE.HemisphereLight('#363A42', '#0C0B09', 1.25);
    this.root.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#FFEBC9', 1.3);
    this.setQuality(core.getQuality());
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.024;
    this.sunLight.shadow.radius = 1.5;
    this.configureShadowFrustum(false);
    this.root.add(this.sunLight);
    this.root.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight('#DAE5FF', 0.6);
    this.fillLight.position.set(-28, 22, -24);
    this.root.add(this.fillLight);
    this.root.add(this.fillLight.target);

    this.root.add(this.pointLightsGroup);
    this.customLightsGroup.name = 'CustomSceneLights';
    this.root.add(this.customLightsGroup);
    this.root.add(
      this.horizonGroup,
      this.particles,
      this.secondaryParticles,
      this.groundDecals,
      this.secondaryGroundDecals
    );
  }

  private computeBaseShadowHalfExtent(isWorldMap: boolean, quality: GraphicsQuality): number {
    if (quality === 'extreme') return isWorldMap ? 56 : 42;
    if (quality === 'high') return isWorldMap ? 46 : 34;
    return isWorldMap ? 36 : 26;
  }

  private configureShadowFrustum(isWorldMap: boolean, halfExtentOverride?: number): void {
    this.isWorldMapScene = isWorldMap;
    this.baseShadowHalfExtent = this.computeBaseShadowHalfExtent(isWorldMap, this.currentQuality);
    const d = halfExtentOverride ?? this.baseShadowHalfExtent;
    this.shadowHalfExtent = d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = Math.max(isWorldMap ? 180 : 140, d * 3.8);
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
    return this.skyColor;
  }

  public getWindStrength(): number {
    return this.windStrength;
  }

  public applySceneAtmosphere(
    theme: SceneTheme,
    opts: LightingContext = {}
  ): void {
    this.context = opts;
    this.currentTheme = opts.overrides?.theme ?? theme;
    const preset = THEME_PRESETS[this.currentTheme];
    this.activePreset = preset;
    this.skyColor.set(preset.skyColor);
    this.configureShadowFrustum(Boolean(opts.isWorldMap));
    const meta = opts.sceneMeta;
    const phi = THREE.MathUtils.degToRad(90 - preset.sunElevation);
    const theta = THREE.MathUtils.degToRad(preset.sunAzimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta).normalize();

    const dirLights = (meta?.lights || []).filter((l) => l.type === 'directional');
    const unityPrimary =
      dirLights.find((l) => l.castShadows === true) ?? dirLights[0];
    const unitySecondary = dirLights.find((l) => l !== unityPrimary);
    if (unityPrimary) {
      const uVec = new THREE.Vector3(
        unityPrimary.direction.x,
        unityPrimary.direction.y,
        unityPrimary.direction.z
      );
      if (uVec.lengthSq() > 0.001) {
        uVec.normalize().negate();
        if (!preset.isNight && uVec.y < 0.22) uVec.y = 0.28;
        // A modest diagonal rake lets the canopy shadow cross the path instead
        // of hiding underneath the tree. Keep night, interiors and explicit MOD
        // overrides in the authored direction.
        if (!preset.isNight && !opts.isWorldMap && !opts.isEnclosedCave) {
          uVec.applyAxisAngle(this.worldUp, 0.33);
          uVec.y = Math.max(0.33, uVec.y * 0.84);
        }
        this.sunDir.copy(uVec.normalize());
      }
      this.sunLight.color.set(unityPrimary.color || preset.sunColor);
      const minSun = opts.isEnclosedCave ? 1.15 : 0.65;
      this.sunLight.intensity = THREE.MathUtils.clamp(unityPrimary.intensity, minSun, 1.8);
      const shadowStr =
        typeof unityPrimary.shadowStrength === 'number' ? unityPrimary.shadowStrength : 0.85;
      this.sunLight.shadow.intensity = THREE.MathUtils.clamp(shadowStr, 0.25, 1.0);
    } else {
      this.sunLight.color.set(preset.sunColor);
      this.sunLight.intensity = preset.sunIntensity;
      this.sunLight.shadow.intensity = 0.78;
    }

    this.secondaryDirection = Boolean(unitySecondary);
    if (unitySecondary) {
      const sVec = new THREE.Vector3(
        unitySecondary.direction.x,
        unitySecondary.direction.y,
        unitySecondary.direction.z
      );
      if (sVec.lengthSq() > 0.001) {
        sVec.normalize().negate().multiplyScalar(42);
        this.fillOffset.copy(sVec);
      }
      this.fillLight.color.set(unitySecondary.color || '#DAE5FF');
      this.fillLight.intensity = THREE.MathUtils.clamp(unitySecondary.intensity, 0.15, 0.85);
    } else {
      this.fillOffset.copy(this.sunDir).multiplyScalar(-36);
      this.fillOffset.y = 15;
      this.fillLight.color.set(opts.isEnclosedCave ? '#9dd3ff' : '#a9d9f3');
      this.fillLight.intensity = opts.isEnclosedCave ? 0.34 : preset.isNight ? 0.1 : 0.19;
    }

    // Retain the authored direction. Balance the warm key with cool skylight so
    // painted vegetation, plaster and skin retain distinct hues in the shade.
    const cave = Boolean(opts.isEnclosedCave);
    const night = preset.isNight;
    const snow = this.currentTheme === 'snow' ||
      /Tex_Ground_04-Edit_/i.test(meta?.terrainSplat?.layers[0]?.url ?? '');
    const desert = /shamo|huizubuluo/i.test(meta?.sceneName ?? '');
    if (cave) {
      this.sunLight.color.set('#bbd6ee');
      this.sunLight.intensity = 0.84;
      this.fillLight.intensity = 0.24;
    } else if (night) {
      this.sunLight.color.set(preset.sunColor);
      this.sunLight.intensity = preset.sunIntensity;
      this.fillLight.intensity = 0.14;
    } else {
      this.sunLight.color.lerp(new THREE.Color(snow ? '#fff4e1' : '#ffebba'), 0.52);
      this.sunLight.intensity = Math.min(1.88, this.sunLight.intensity * (snow ? 1.01 : 1.12));
      this.sunLight.shadow.intensity = Math.min(1, this.sunLight.shadow.intensity * 1.1);
    }

    // Unity Linear-space ambient decoding (Flat AmbientMode=3 applies skyColor uniformly; Trilight=1 uses sky/equator/ground)
    if (cave) {
      this.hemiLight.color.set('#7096b5');
      this.hemiLight.groundColor.set('#796452');
      this.hemiLight.intensity = 1.0;
    } else if (night) {
      this.hemiLight.color.set('#5779a1');
      this.hemiLight.groundColor.set('#855942');
      this.hemiLight.intensity = 0.86;
    } else if (meta?.ambient) {
      const skyLin = parseUnityLinearAmbientHex(meta.ambient.sky || '#363A42');
      const ambInt = THREE.MathUtils.clamp(meta.ambient.intensity ?? 1.0, 0.5, 1.5);
      if (meta.ambient.mode === 1) {
        const eqLin = parseUnityLinearAmbientHex(
          meta.ambient.equator || meta.ambient.sky || '#1D2022'
        );
        const grLin = parseUnityLinearAmbientHex(
          meta.ambient.ground || meta.ambient.sky || '#0C0B09'
        );
        this.hemiLight.color.copy(skyLin).lerp(eqLin, 0.25);
        this.hemiLight.groundColor.copy(grLin).lerp(eqLin, 0.35);
      } else {
        this.hemiLight.color.copy(skyLin);
        this.hemiLight.groundColor.copy(skyLin).multiplyScalar(0.92);
      }
      this.hemiLight.intensity = ambInt;
      this.hemiLight.color.lerp(new THREE.Color('#90c4da'), 0.46);
      this.hemiLight.groundColor.lerp(new THREE.Color('#b49d78'), 0.27);
    } else {
      this.hemiLight.color.set(preset.skyColor);
      this.hemiLight.groundColor.set(preset.groundColor);
      this.hemiLight.intensity = preset.hemiIntensity;
    }
    this.nativeAmbient.copy(this.hemiLight.color);

    if (meta?.skybox?.baseUrl && (!preset.isNight || /night/i.test(meta.skybox.baseUrl))) {
      this.core.scene.background = loadSkyboxCubemap(meta.skybox.baseUrl);
      this.sky.visible = false;
    } else if (opts.isEnclosedCave) {
      this.sky.visible = false;
      this.core.scene.background = new THREE.Color('#0b1723');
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

    const domeMat = this.iblDome.material as THREE.ShaderMaterial;
    domeMat.uniforms.uSkyTop.value.set(preset.skyColor);
    domeMat.uniforms.uSkyHorizon.value.set(preset.skyColor);
    domeMat.uniforms.uGround.value.set(preset.groundColor);

    if (preset.isNight) {
      const envTarget = this.core.pmrem.fromScene(this.skyScene, 0.04);
      this.core.setEnvironmentTarget(envTarget);
      this.core.scene.environmentIntensity = 0.14;
    } else {
      this.core.setEnvironmentTarget(null);
      this.core.scene.environmentIntensity = 0.0;
    }

    if (meta?.fog?.enabled) {
      const fogCol = new THREE.Color(meta.fog.color || preset.fogColor).getHex();
      this.core.scene.fog =
        meta.fog.end > meta.fog.start
          ? new THREE.Fog(fogCol, Math.max(25, meta.fog.start), Math.max(120, meta.fog.end))
          : new THREE.FogExp2(fogCol, Math.min(0.003, meta.fog.density || 0.0015));
    } else if (opts.isWorldMap) {
      // BigMap: foreground crisp, blend far ocean horizon smoothly
      this.core.scene.fog = new THREE.Fog('#8bc1eb', 165, 480);
    } else if (!meta) {
      this.core.scene.fog = new THREE.Fog(preset.fogColor, 65, 220);
    } else {
      this.core.scene.fog = null;
    }

    this.nativeFog = this.core.scene.fog;
    this.airTint.set(cave ? '#40566e' : night ? '#516f9a' : snow ? '#abcbe7' : desert ? '#ead2ad' : '#9ec8cb');
    this.defaults = {
      sunElevation: THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.asin(this.sunDir.y)), 4, 88),
      sunAzimuth: (THREE.MathUtils.radToDeg(Math.atan2(this.sunDir.x, this.sunDir.z)) + 360) % 360,
      sunColor: '#' + this.sunLight.color.getHexString(),
      sunIntensity: this.sunLight.intensity,
      shadowStrength: this.sunLight.shadow.intensity,
      exposure: cave ? 1.26 : night ? 1.10 : snow ? 1.08 : meta ? 1.18 : 1.03,
      tint: cave ? '#fff6eb' : night ? '#fff2e5' : snow ? '#f5fbff' : preset.gradeTint,
      shadowTint: cave ? '#c4e0f8' : night ? '#b4d0fa' : snow ? '#bcdaff' : '#cdecff',
      contrast: cave || night ? 0.99 : 1.02,
      saturation: night ? 1.07 : snow ? 1.04 : 1.07,
      vignette: night || cave ? 0.22 : 0.13,
      sharpness: 0.42,
      bloomStrength: night || cave ? 0.28 : snow ? 0.09 : 0.18,
      ambientOcclusion: cave ? 1.14 : 1,
      occlusionRadius: opts.isWorldMap ? 2.4 : cave ? 1.25 : 1.05,
      lightShafts: cave || night ? 0 : snow ? 0.27 : opts.isWorldMap ? 0.58 : 1.08,
      cloudShadows: cave || night ? 0 : snow ? 0.26 : opts.isWorldMap ? 0.64 : 0.55,
      aerialPerspective: opts.isWorldMap ? 0.21 : cave ? 0.12 : 0.13,
      fogDensity: this.nativeFog instanceof THREE.FogExp2 ? this.nativeFog.density :
        this.nativeFog ? 1.5 / this.nativeFog.far : 0,
      windStrength: cave ? 0.28 : meta?.isBattle ? 0.35 : snow ? 1.28 : 1,
      particleMode: snow ? 'snow' : cave || desert ? 'dust' : preset.particleMode,
      particleDensity: opts.isWorldMap ? 0.45 : 1,
    };

    this.rebuildPointLights(meta, Boolean(opts.isEnclosedCave), opts.center);

    const center = opts.center ?? new THREE.Vector3(opts.isWorldMap ? -240 : 0, 0, opts.isWorldMap ? 240 : 0);
    if (!meta) {
      this.rebuildHorizon(center, opts.isWorldMap ? 680 : 190, preset);
    } else {
      this.clearHorizon();
    }

    this.particles.setShelter(opts.fixtures?.indoor);
    this.particles.focus.copy(center);
    this.secondaryParticles.setShelter(opts.fixtures?.indoor);
    this.secondaryParticles.focus.copy(center);
    this.groundDecals.setShelter(opts.fixtures?.indoor);
    this.groundDecals.focus.copy(center);
    this.secondaryGroundDecals.setShelter(opts.fixtures?.indoor);
    this.secondaryGroundDecals.focus.copy(center);
    this.setActiveTerrain(opts.terrainMeshes ?? [], opts.terrainHeightField ?? null, opts.fixtures?.indoor);
    this.setActiveGroundFoliage(opts.groundFoliageMaterials ?? []);
    this.setOverrides(opts.overrides ?? {});
  }

  public setActiveGroundFoliage(materials: THREE.Material[]): void {
    if (this.activeGroundFoliageMaterials !== materials) {
      for (const prev of this.activeGroundFoliageMaterials) {
        prev.visible = true;
      }
      this.activeGroundFoliageMaterials = materials;
    }
    this.applyGroundFoliageVisibility();
  }

  private applyGroundFoliageVisibility(): void {
    const visible = !this.lastHideGroundFoliage;
    for (const mat of this.activeGroundFoliageMaterials) {
      mat.visible = visible;
    }
  }

  public setActiveTerrain(
    meshes: THREE.Mesh[],
    prebuiltHeightField?: TerrainHeightField | null,
    shelter?: THREE.Box3
  ): void {
    this.activeTerrainMeshes = meshes;
    if (this.ownedHeightField) {
      this.ownedHeightField.dispose();
      this.ownedHeightField = null;
    }
    const field =
      prebuiltHeightField ?? (meshes.length === 1 ? buildTerrainHeightField(meshes[0]) : null);
    if (!prebuiltHeightField && field) {
      this.ownedHeightField = field;
    }
    this.particles.setGroundHeightField(field);
    this.secondaryParticles.setGroundHeightField(field);
    this.groundDecals.setGroundHeightField(field);
    this.secondaryGroundDecals.setGroundHeightField(field);
    if (shelter !== undefined) {
      this.groundDecals.setShelter(shelter);
      this.secondaryGroundDecals.setShelter(shelter);
    }
    this.applyWeatherGroundUniforms(shelter);
  }

  private applyWeatherGroundUniforms(shelter = this.context.fixtures?.indoor): void {
    const cover = this.lastGroundCover;
    const tileScale = this.lastGroundTileScale;
    const tex = cover > 0.001 ? this.ownedGroundTexture : null;
    for (const mesh of this.activeTerrainMeshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const wg = mat?.userData?.__jyx3WeatherGround as WeatherGroundUniforms | undefined;
        if (!wg) continue;
        wg.uWeatherGroundCover.value = cover;
        wg.uWeatherGroundTint.value.set(this.lastGroundTint);
        wg.uWeatherGroundTileScale.value = tileScale;
        if (!shelter) wg.uWeatherGroundShelter.value.set(0, 0, -1, -1);
        else {
          const { min, max } = shelter;
          wg.uWeatherGroundShelter.value.set(
            (min.x + max.x) / 2,
            (min.z + max.z) / 2,
            (max.x - min.x) / 2,
            (max.z - min.z) / 2
          );
        }
        wg.setMap(tex);
      }
    }
  }

  private syncGroundTexture(spec: string | undefined, cover: number, tileScale: number, tint: string): void {
    this.lastGroundCover = Math.max(0, Math.min(1, Number.isFinite(cover) ? cover : 0));
    this.lastGroundTileScale = Number.isFinite(tileScale) ? Math.max(0.02, Math.min(2, tileScale)) : 0.18;
    this.lastGroundTint = /^#[0-9a-f]{6}$/i.test(tint) ? tint : '#ffffff';
    const raw = (spec ?? '').trim();
    const key = this.lastGroundCover > 0.001 ? raw : '';
    if (key === this.groundTextureKey) {
      this.applyWeatherGroundUniforms();
      return;
    }
    this.groundTextureKey = key;
    const seq = ++this.groundTextureSeq;
    if (!key) {
      if (this.ownedGroundTexture) {
        this.ownedGroundTexture.dispose();
        this.ownedGroundTexture = null;
      }
      this.applyWeatherGroundUniforms();
      return;
    }
    this.applyWeatherGroundUniforms();
    trackPendingAsset(
      (async () => {
        const sync = resolveModAssetUrlSync(key);
        const candidate = isLocalModAssetPath(sync) ? await resolveModAssetUrlAsync(key) : sync;
        const url = withBasePath(candidate);
        if (seq !== this.groundTextureSeq) return;
        const img = await new Promise<HTMLImageElement | null>((resolve) => {
          if (typeof Image === 'undefined') {
            resolve(null);
            return;
          }
          const im = new Image();
          im.crossOrigin = 'anonymous';
          im.onload = () => resolve(im);
          im.onerror = () => resolve(null);
          im.src = url;
        });
        if (seq !== this.groundTextureSeq || !img || img.naturalWidth === 0) return;
        if (this.ownedGroundTexture) {
          this.ownedGroundTexture.dispose();
          this.ownedGroundTexture = null;
        }
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = GRAPHICS_PROFILES[this.core.getQuality()].anisotropy;
        tex.needsUpdate = true;
        this.ownedGroundTexture = tex;
        this.applyWeatherGroundUniforms();
      })()
    );
  }

  public getDefaults(): Required<SceneAtmosphere> | undefined {
    return this.defaults;
  }

  /** Replace the sparse MOD patch. Uniform edits keep the imported lights, sky and shadow frustum intact. */
  public setOverrides(overrides: SceneAtmosphereOverrides): void {
    if (!this.defaults) return;
    if (overrides.theme && overrides.theme !== this.currentTheme) {
      this.applySceneAtmosphere(overrides.theme, { ...this.context, overrides });
      return;
    }
    const s = { ...this.defaults, ...overrides };
    this.sunDir.setFromSphericalCoords(1,
      THREE.MathUtils.degToRad(90 - s.sunElevation), THREE.MathUtils.degToRad(s.sunAzimuth));
    this.sunLight.color.set(s.sunColor);
    this.sunLight.intensity = s.sunIntensity;
    this.sunLight.shadow.intensity = s.shadowStrength;
    this.sunOffset.copy(this.sunDir).multiplyScalar(56);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    if (!this.secondaryDirection) {
      this.fillOffset.copy(this.sunDir).multiplyScalar(-36);
      this.fillOffset.y = 15;
    }
    this.followFocusPoint(this.particles.focus);
    const { sceneMeta, isWorldMap } = this.context;
    const { fogColor, ambientColor } = overrides;
    // Legacy scenes also carry a copy of Unity's *linear* hex colours. Use
    // the native Trilight/linear fog until an author actually changes them.
    this.hemiLight.color.copy(this.nativeAmbient);
    if (ambientColor && !['#a8c0d8', sceneMeta?.ambient?.sky?.toLowerCase()].includes(ambientColor.toLowerCase())) {
      this.hemiLight.color.set(ambientColor);
    }
    const fog = overrides.fogDensity === undefined ? this.nativeFog?.clone() ?? null :
      s.fogDensity === 0 ? null : new THREE.FogExp2(this.nativeFog?.color ?? this.activePreset.fogColor, s.fogDensity);
    if (fog && fogColor && !['#1c2530', sceneMeta?.fog?.color?.toLowerCase()].includes(fogColor.toLowerCase())) {
      fog.color.set(fogColor);
    }
    this.core.scene.fog = fog;
    this.core.setExposure(s.exposure);
    this.post.setAtmosphere(s, this.sunLight, getBrushTile(), this.airTint, isWorldMap ? 14 : 7);
    this.windStrength = s.windStrength;
    const qParticles = GRAPHICS_PROFILES[this.core.getQuality()].particles;
    const pEffect = overrides.particleGroundEffect ?? 'none';
    const spEffect = overrides.secondaryParticleGroundEffect ?? 'none';
    this.particles.configure(s.particleMode, s.particleDensity, qParticles, Boolean(isWorldMap));
    this.particles.setTexture(overrides.particleTexture, overrides.particleScale ?? 1, overrides.particleTextureRatio ?? 1);
    this.particles.setGroundEffect(pEffect);
    this.groundDecals.configure(pEffect, s.particleDensity, qParticles, Boolean(isWorldMap));
    this.groundDecals.setTexture(overrides.particleTexture, overrides.particleScale ?? 1, overrides.particleTextureRatio ?? 1);

    const spDensity = overrides.secondaryParticleDensity ?? s.particleDensity;
    this.secondaryParticles.configure(overrides.secondaryParticleMode ?? 'none', spDensity, qParticles, Boolean(isWorldMap));
    this.secondaryParticles.setTexture(overrides.secondaryParticleTexture, overrides.secondaryParticleScale ?? 1, overrides.secondaryParticleTextureRatio ?? 1);
    this.secondaryParticles.setGroundEffect(spEffect);
    this.secondaryGroundDecals.configure(spEffect, spDensity, qParticles, Boolean(isWorldMap));
    this.secondaryGroundDecals.setTexture(overrides.secondaryParticleTexture, overrides.secondaryParticleScale ?? 1, overrides.secondaryParticleTextureRatio ?? 1);

    this.lastHideGroundFoliage =
      overrides.hideGroundFoliage ?? ((overrides.groundCover ?? 0) >= 0.35);
    this.applyGroundFoliageVisibility();

    this.syncGroundTexture(
      overrides.groundTexture,
      overrides.groundCover ?? 0,
      overrides.groundTileScale ?? 0.18,
      overrides.groundTint ?? '#ffffff'
    );
  }

  /**
   * Follows player while snapping the directional shadow frustum to exact texel increments
   * so moving across stone tiles & terrain never causes shimmering shadow edges.
   */
  public followFocusPoint(pos: THREE.Vector3, viewDistance?: number): void {
    const upRef = Math.abs(this.sunDir.y) > 0.98 ? this.fallbackUp : this.worldUp;
    this.snapRight.crossVectors(upRef, this.sunDir).normalize();
    this.snapUp.crossVectors(this.sunDir, this.snapRight).normalize();
    const shadow = this.sunLight.shadow;
    const res = Math.max(512, shadow.mapSize.x);
    const d = this.context.fitGroundShadows && this.sunLight.castShadow
      ? fitGroundShadow(this.core.camera, pos, this.snapRight, this.snapUp, this.baseShadowHalfExtent, this.shadowOffset)
      : 0;
    if (d) {
      // Snap the projection to whole texels. The sun direction, target,
      // intensity and authored camera stay unchanged.
      const step = 2 * d / res;
      const x = Math.round(this.shadowOffset.x / step) * step;
      const y = Math.round(this.shadowOffset.y / step) * step;
      const cam = shadow.camera;
      if (d !== this.shadowHalfExtent || cam.left !== x - d || cam.bottom !== y - d) {
        this.shadowHalfExtent = d;
        cam.left = x - d;
        cam.right = x + d;
        cam.bottom = y - d;
        cam.top = y + d;
        cam.updateProjectionMatrix();
      }
    } else if (typeof viewDistance === 'number' && Number.isFinite(viewDistance)) {
      const clamped = THREE.MathUtils.clamp(
        viewDistance * 0.95,
        this.baseShadowHalfExtent,
        this.baseShadowHalfExtent * 1.85
      );
      const desired = Math.ceil(clamped / 4) * 4;
      if (this.shadowHalfExtent < this.baseShadowHalfExtent || Math.abs(desired - this.shadowHalfExtent) >= 4 ||
          shadow.camera.left !== -this.shadowHalfExtent || shadow.camera.bottom !== -this.shadowHalfExtent) {
        this.configureShadowFrustum(this.isWorldMapScene, desired);
      }
    }
    const texelSize = (this.shadowHalfExtent * 2) / res;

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

    if (this.lantern) {
      this.lantern.position.copy(pos);
      this.lantern.position.x += .45;
      this.lantern.position.y += 2.52;
      this.lantern.position.z += .68;
    }
    if (pos.distanceToSquared(this.lightFocus) > 1) this.selectLocalLights(pos);
    this.particles.focus.copy(pos);
    this.secondaryParticles.focus.copy(pos);
    this.groundDecals.focus.copy(pos);
    this.secondaryGroundDecals.focus.copy(pos);
    this.fillLight.target.position.copy(pos);
    this.fillLight.position.copy(pos).add(this.fillOffset);
    this.fillLight.target.updateMatrixWorld();
  }

  /** Warm a different light permutation without resizing live shadow maps or
   * restarting weather, particles and ground effects. No render occurs here. */
  public setShaderLightBudget(quality: GraphicsQuality): void {
    this.sunLight.castShadow = GRAPHICS_PROFILES[quality].shadowSize > 0;
    this.selectLocalLights(this.lightFocus, quality);
  }

  public setQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality;
    const profile = GRAPHICS_PROFILES[quality];
    const shadowRes = Math.max(512, Math.min(profile.shadowSize, this.core.renderer.capabilities.maxTextureSize));
    this.sunLight.castShadow = profile.shadowSize > 0;
    if (this.sunLight.shadow.mapSize.x !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.configureShadowFrustum(this.isWorldMapScene);
    this.selectLocalLights(this.sunLight.target.position, quality);
    this.particles.setQuality(profile.particles);
    this.secondaryParticles.setQuality(profile.particles);
    this.groundDecals.setQuality(profile.particles);
    this.secondaryGroundDecals.setQuality(profile.particles);
  }

  public setPropLights(lights: THREE.PointLight[]): void {
    if (!lights.length && !this.propLights.length) return;
    this.propLights = lights;
    this.selectLocalLights(this.sunLight.target.position);
  }

  private applyCustomLightTransformAndProps(
    handle: {
      def: SceneLight;
      light: THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight;
      target?: THREE.Object3D;
    },
    def: SceneLight
  ): void {
    handle.def = def;
    const { light, target } = handle;
    light.color.set(def.color || '#ffe3b3');
    light.intensity = Math.max(0, def.intensity ?? 2.5);
    light.position.set(def.position.x, def.position.y, def.position.z);
    if ((light as THREE.PointLight).isPointLight) {
      const pl = light as THREE.PointLight;
      pl.distance = Math.max(0, def.distance ?? 12);
      pl.decay = Math.max(0, def.decay ?? 1.5);
    } else if ((light as THREE.SpotLight).isSpotLight) {
      const sp = light as THREE.SpotLight;
      sp.distance = Math.max(0, def.distance ?? 12);
      sp.decay = Math.max(0, def.decay ?? 1.5);
      sp.angle = THREE.MathUtils.degToRad(Math.max(1, Math.min(89, def.angleDeg ?? 38)));
      sp.penumbra = Math.max(0, Math.min(1, def.penumbra ?? 0.35));
    }
    if (target) {
      const euler = new THREE.Euler(def.rotation?.x ?? -Math.PI / 3, def.rotation?.y ?? 0, def.rotation?.z ?? 0, 'XYZ');
      const fwd = new THREE.Vector3(0, 0, -1).applyEuler(euler).normalize();
      const dist = (light as THREE.DirectionalLight).isDirectionalLight ? 12 : Math.max(4, def.distance || 8);
      target.position.set(
        def.position.x + fwd.x * dist,
        def.position.y + fwd.y * dist,
        def.position.z + fwd.z * dist
      );
      target.updateMatrixWorld(true);
    }
    light.userData._customLightEnabled = def.enabled !== false;
    light.userData._customCastShadow = Boolean(def.castShadow);
    light.userData._isCustomLight = true;
  }

  public clearCustomLights(): void {
    for (const h of this.customLightHandles.values()) {
      h.light.shadow?.map?.dispose();
      if (typeof (h.light as THREE.PointLight).dispose === 'function') {
        (h.light as THREE.PointLight).dispose();
      }
    }
    this.customLightHandles.clear();
    this.customLightsGroup.clear();
  }

  /** Sets scene-authored + fallback GLB punctual lights managed under quality budgets. */
  public setCustomLights(lights: SceneLight[] | undefined | null, focus?: THREE.Vector3): void {
    this.clearCustomLights();
    if (!lights || lights.length === 0) {
      this.selectLocalLights(focus ?? this.sunLight.target.position);
      return;
    }
    for (const def of lights) {
      let light: THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight;
      let target: THREE.Object3D | undefined;
      if (def.type === 'spot') {
        const sp = new THREE.SpotLight(
          def.color || '#ffe3b3',
          def.intensity ?? 3,
          def.distance ?? 14,
          THREE.MathUtils.degToRad(def.angleDeg ?? 38),
          def.penumbra ?? 0.35,
          def.decay ?? 1.5
        );
        sp.shadow.mapSize.set(512, 512);
        sp.shadow.bias = -0.0005;
        target = sp.target;
        this.customLightsGroup.add(sp, target);
        light = sp;
      } else if (def.type === 'directional') {
        const dl = new THREE.DirectionalLight(def.color || '#ffe3b3', def.intensity ?? 1.2);
        dl.shadow.mapSize.set(1024, 1024);
        dl.shadow.bias = -0.0004;
        dl.shadow.camera.left = -22;
        dl.shadow.camera.right = 22;
        dl.shadow.camera.top = 22;
        dl.shadow.camera.bottom = -22;
        dl.shadow.camera.near = 1;
        dl.shadow.camera.far = 90;
        target = dl.target;
        this.customLightsGroup.add(dl, target);
        light = dl;
      } else {
        const pl = new THREE.PointLight(
          def.color || '#ffe3b3',
          def.intensity ?? 2.5,
          def.distance ?? 12,
          def.decay ?? 1.5
        );
        pl.shadow.mapSize.set(512, 512);
        pl.shadow.bias = -0.0008;
        this.customLightsGroup.add(pl);
        light = pl;
      }
      light.name = `CustomLight:${def.id}`;
      const handle = { def, light, target };
      this.applyCustomLightTransformAndProps(handle, def);
      this.customLightHandles.set(def.id, handle);
    }
    this.selectLocalLights(focus ?? this.sunLight.target.position);
  }

  /** Updates a single custom light in-place (zero rebuild while dragging gizmo or Inspector sliders). */
  public updateCustomLightInPlace(def: SceneLight): boolean {
    const existing = this.customLightHandles.get(def.id);
    if (!existing || existing.def.type !== def.type) return false;
    this.applyCustomLightTransformAndProps(existing, def);
    this.selectLocalLights(this.sunLight.target.position);
    return true;
  }

  private selectLocalLights(pos: THREE.Vector3, quality = this.core.getQuality()): void {
    this.lightFocus.copy(pos);
    const profile = GRAPHICS_PROFILES[quality];
    const pointBudget = profile.pointLights;
    const spotBudget = profile.spotLights;
    let remainingShadows = profile.customShadows;

    const customPoints: THREE.PointLight[] = [];
    const customSpots: THREE.SpotLight[] = [];
    const customDirs: THREE.DirectionalLight[] = [];
    for (const h of this.customLightHandles.values()) {
      if (!h.light.userData._customLightEnabled) {
        h.light.visible = false;
        h.light.castShadow = false;
        continue;
      }
      if ((h.light as THREE.PointLight).isPointLight) {
        customPoints.push(h.light as THREE.PointLight);
      } else if ((h.light as THREE.SpotLight).isSpotLight) {
        customSpots.push(h.light as THREE.SpotLight);
      } else if ((h.light as THREE.DirectionalLight).isDirectionalLight) {
        customDirs.push(h.light as THREE.DirectionalLight);
      }
    }

    const baseLights = this.propLights.length
      ? this.pointLightsGroup.children.concat(this.propLights)
      : [...this.pointLightsGroup.children];
    const allPoints: THREE.Object3D[] = customPoints.length
      ? (customPoints as THREE.Object3D[]).concat(baseLights)
      : baseLights;

    if (allPoints.length > pointBudget) {
      // Use the lights near the player even in a long dungeon. Author-placed custom lights get a
      // slight proximity preference so deliberate mood lighting stays active.
      const point = new THREE.Vector3();
      for (const light of allPoints) {
        const p =
          light.parent === this.pointLightsGroup || light.parent === this.customLightsGroup
            ? light.position
            : light.getWorldPosition(point);
        const customWeight = light.userData._isCustomLight ? 0.55 : 1;
        light.userData.distanceScore =
          light === this.lantern
            ? -1
            : p.distanceToSquared(pos) * (light.visible ? 0.94 : 1) * customWeight;
      }
      allPoints.sort((a, b) => a.userData.distanceScore - b.userData.distanceScore);
    }
    allPoints.forEach((light, i) => {
      light.visible = i < pointBudget;
      if (light.userData._isCustomLight) {
        const wantShadow = Boolean(light.userData._customCastShadow) && light.visible && remainingShadows > 0;
        (light as THREE.PointLight).castShadow = wantShadow;
        if (wantShadow) remainingShadows--;
      }
    });

    if (customSpots.length > spotBudget) {
      customSpots.sort((a, b) => a.position.distanceToSquared(pos) - b.position.distanceToSquared(pos));
    }
    customSpots.forEach((sp, i) => {
      sp.visible = i < spotBudget;
      const wantShadow = Boolean(sp.userData._customCastShadow) && sp.visible && remainingShadows > 0;
      sp.castShadow = wantShadow;
      if (wantShadow) remainingShadows--;
    });

    const maxExtraDirs = 2;
    customDirs.forEach((dl, i) => {
      dl.visible = i < maxExtraDirs;
      const wantShadow = Boolean(dl.userData._customCastShadow) && dl.visible && remainingShadows > 0;
      dl.castShadow = wantShadow;
      if (wantShadow) remainingShadows--;
    });
  }

  private rebuildPointLights(meta: Jyx2SceneMeta | null | undefined, cave: boolean, center?: THREE.Vector3): void {
    this.pointLightsGroup.clear();
    this.lantern = undefined;
    const focus = center ?? this.sunLight.target.position;
    // One warm key follows the actor/focus. Include it in the same light
    // budget as wall and table lamps to avoid overexposing pale costumes.
    if (cave || this.context.hasPointLight || this.activePreset.isNight) {
      const lantern = new THREE.PointLight(cave ? '#ffbc77' : '#ffd399',
        cave ? (meta?.isBattle ? 3.9 : 3.35) : 1.8, meta?.isBattle ? 8.5 : 6.3, 1.45);
      lantern.position.copy(focus);
      this.lantern = lantern;
      this.pointLightsGroup.add(lantern);
    }
    for (const l of meta?.lights ?? []) {
      if (l.type !== 'point') continue;
      const pl = new THREE.PointLight(
        l.color || '#ffae66',
        Math.min(4.2, l.intensity * (l.range <= 2.5 ? .73 : 1.15)),
        Math.max(2.7, l.range * 1.65),
        1.5
      );
      pl.position.set(l.position.x, l.position.y, l.position.z);
      this.pointLightsGroup.add(pl);
    }
    this.clearLanterns();
    const lamps = this.context.fixtures?.lamps;
    if (lamps?.length && (this.activePreset.isNight || cave)) {
      const fixtures = lamps.filter(l => !l.stand || this.currentTheme === 'night_inn');
      if (fixtures.length) {
        this.lanterns = buildLanterns(fixtures);
        this.root.add(this.lanterns.root);
        for (const l of fixtures) {
          if (this.pointLightsGroup.children.some(light =>
            light !== this.lantern && light.position.distanceToSquared(l.position) < 1.5)) continue;
          const point = new THREE.PointLight('#ffac5d', l.stand ? 4.7 : 3.6, 6.8, 1.55);
          point.position.copy(l.position);
          point.position.y += l.stand ? .44 : .06;
          point.userData.flame = point.intensity;
          this.pointLightsGroup.add(point);
        }
      }
    }
    this.selectLocalLights(focus);
  }

  private clearLanterns(): void {
    if (!this.lanterns) return;
    this.root.remove(this.lanterns.root);
    disposeObjectSubtree(this.lanterns.root);
    this.lanterns = undefined;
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

  public update(dt: number, elapsed: number): void {
    this.windTime += dt * this.windStrength;
    this.post.setWindTime(this.windTime);
    const { camera, renderer } = this.core;
    const scale = .5 * renderer.domElement.height * camera.projectionMatrix.elements[5];
    this.particles.update(elapsed, this.windTime, scale);
    this.secondaryParticles.update(elapsed, this.windTime, scale);
    this.groundDecals.update(elapsed);
    this.secondaryGroundDecals.update(elapsed);
    if (this.lanterns) {
      this.lanterns.uniforms.uScale.value = scale;
      this.lanterns.uniforms.uTime.value = elapsed;
      for (const lamp of this.pointLightsGroup.children) {
        if (lamp.visible && lamp.userData.flame) {
          (lamp as THREE.PointLight).intensity =
            lamp.userData.flame * (.96 + .04 * Math.sin(elapsed * 3.6 + lamp.position.x * 3));
        }
      }
    }
  }

  public dispose(): void {
    this.groundTextureSeq++;
    if (this.ownedGroundTexture) {
      this.ownedGroundTexture.dispose();
      this.ownedGroundTexture = null;
    }
    if (this.ownedHeightField) {
      this.ownedHeightField.dispose();
      this.ownedHeightField = null;
    }
    this.core.scene.remove(this.root);
    this.clearCustomLights();
    this.sunLight.dispose();
    this.clearHorizon();
    this.particles.dispose();
    this.secondaryParticles.dispose();
    this.groundDecals.dispose();
    this.secondaryGroundDecals.dispose();
    this.clearLanterns();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.iblDome.geometry.dispose();
    (this.iblDome.material as THREE.Material).dispose();
  }
}
