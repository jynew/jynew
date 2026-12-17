import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { SceneTheme } from '../../core/schema/modSchema';
import { loadSkyboxCubemap } from '../core/AssetCache';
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
    sunIntensity: 1.32,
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
    particleColor: '#f7e5a8',
    particleCount: 110,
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
    particleCount: 140,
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
    particleCount: 150,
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
    particleCount: 80,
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
    particleCount: 300,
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
    particleCount: 140,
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
    particleCount: 180,
    particleMode: 'embers',
    isNight: true,
  },
};

let sharedParticleTex: THREE.CanvasTexture | null = null;
function getSoftParticleTexture(): THREE.CanvasTexture {
  if (sharedParticleTex) return sharedParticleTex;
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
  sharedParticleTex = new THREE.CanvasTexture(c);
  sharedParticleTex.colorSpace = THREE.SRGBColorSpace;
  return sharedParticleTex;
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
  private propLights: THREE.PointLight[] = [];
  private lantern?: THREE.PointLight;
  private lightFocus = new THREE.Vector3(Infinity, Infinity, Infinity);
  private horizonGroup = new THREE.Group();
  private particles: THREE.Points | null = null;
  private particleVelocities: Float32Array | null = null;

  private sunDir = new THREE.Vector3(0.45, 0.75, 0.45).normalize();
  private sunOffset = new THREE.Vector3(24, 38, 22);
  private fillOffset = new THREE.Vector3(-28, 22, -24);
  private skyColor = new THREE.Color();
  private shadowHalfExtent = 24;
  private currentTheme: SceneTheme = 'village';
  private activePreset: ThemeAtmospherePreset = THEME_PRESETS.village;
  private overrides: SceneAtmosphereOverrides = {};
  private windStrength = 1.0;

  // Scratch vectors for texel-snapping shadow frustum to avoid shadow edge shimmer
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
    this.root.add(this.horizonGroup);
  }

  private configureShadowFrustum(isWorldMap: boolean): void {
    const d = isWorldMap ? 34 : 20;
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
    return this.skyColor;
  }

  public getWindStrength(): number {
    return this.windStrength;
  }

  public getActivePreset(): ThemeAtmospherePreset {
    return this.activePreset;
  }

  public applySceneAtmosphere(
    theme: SceneTheme,
    opts: {
      isWorldMap?: boolean;
      isEnclosedCave?: boolean;
      sceneMeta?: Jyx2SceneMeta | null;
      center?: THREE.Vector3;
      overrides?: SceneAtmosphereOverrides;
    } = {}
  ): void {
    const resolvedTheme = opts.overrides?.theme ?? theme;
    this.currentTheme = resolvedTheme;
    const preset = { ...THEME_PRESETS[resolvedTheme] };
    this.activePreset = preset;
    this.skyColor.set(preset.skyColor);
    if (opts.overrides) this.overrides = { ...this.overrides, ...opts.overrides };

    this.configureShadowFrustum(Boolean(opts.isWorldMap));

    const meta = opts.sceneMeta;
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
    if (!preset.isNight && !opts.isEnclosedCave) {
      this.sunLight.color.lerp(new THREE.Color('#ffedc1'), 0.44);
      this.sunLight.intensity = Math.min(1.85, this.sunLight.intensity * 1.09);
    }
    this.sunOffset.copy(this.sunDir).multiplyScalar(56);
    this.followFocusPoint(opts.center ?? new THREE.Vector3());

    // Unity Linear-space ambient decoding (Flat AmbientMode=3 applies skyColor uniformly; Trilight=1 uses sky/equator/ground)
    if (opts.isEnclosedCave) {
      const skyLin = parseUnityLinearAmbientHex(meta?.ambient?.sky || '#363A42');
      const skyC = new THREE.Color().setRGB(
        Math.max(skyLin.r, 0.22),
        Math.max(skyLin.g, 0.25),
        Math.max(skyLin.b, 0.32),
        THREE.LinearSRGBColorSpace
      );
      const groundC = skyC.clone().multiplyScalar(0.88);
      this.hemiLight.color.copy(skyC);
      this.hemiLight.groundColor.copy(groundC);
      this.hemiLight.intensity = 1.0;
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
    } else {
      this.hemiLight.color.set(preset.skyColor);
      this.hemiLight.groundColor.set(preset.groundColor);
      this.hemiLight.intensity = preset.hemiIntensity;
    }

    if (opts.isEnclosedCave) {
      this.hemiLight.color.lerp(new THREE.Color('#91b6cb'), 0.6);
      this.hemiLight.groundColor.lerp(new THREE.Color('#9b7866'), 0.42);
    } else if (!preset.isNight && meta?.ambient) {
      this.hemiLight.color.lerp(new THREE.Color('#9dc9dc'), 0.42);
      this.hemiLight.groundColor.lerp(new THREE.Color('#bea786'), 0.24);
    }

    if (meta?.skybox?.baseUrl) {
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
    } else if (opts.isWorldMap) {
      // BigMap: foreground crisp, blend far ocean horizon smoothly
      this.core.scene.fog = new THREE.Fog('#8bc1eb', 165, 480);
    } else if (!meta) {
      this.core.scene.fog = new THREE.Fog(preset.fogColor, 65, 220);
    } else {
      this.core.scene.fog = null;
    }

    this.core.setExposure(this.overrides.exposure ??
      (opts.isEnclosedCave ? 1.35 : preset.isNight ? 1.05 : meta ? 1.19 : 1.03));
    this.post.setDefaultBloomStrength(preset.isNight ? 0.22 : 0.12);
    this.post.setBloomStrength(this.overrides.bloomStrength);
    this.post.setColorGrade({
      tint: opts.isEnclosedCave ? '#fff2e2' : preset.gradeTint,
      shadowTint: opts.isEnclosedCave ? '#c4e0f8' : preset.isNight ? '#c3d4ee' : '#d3edff',
      contrast: preset.isNight || opts.isEnclosedCave ? 0.985 : 1.018,
      saturation: preset.isNight ? 1.02 : 1.06,
      vignette: preset.isNight || opts.isEnclosedCave ? 0.20 : 0.115,
    });
    this.windStrength = this.overrides.windStrength ?? 1.0;

    this.rebuildPointLights(meta, Boolean(opts.isEnclosedCave), opts.center);

    const center = opts.center ?? new THREE.Vector3(opts.isWorldMap ? -240 : 0, 0, opts.isWorldMap ? 240 : 0);
    if (!meta) {
      this.rebuildHorizon(center, opts.isWorldMap ? 680 : 190, preset);
    } else {
      this.clearHorizon();
    }

    this.rebuildParticles(center, opts.isWorldMap ? 42 : 21, preset);
  }

  public setOverrides(overrides: SceneAtmosphereOverrides, center?: THREE.Vector3): void {
    this.overrides = { ...overrides };
    this.applySceneAtmosphere(overrides.theme ?? this.currentTheme, {
      center,
      overrides: this.overrides,
    });
  }

  /**
   * Follows player while snapping the directional shadow frustum to exact texel increments
   * so moving across stone tiles & terrain never causes shimmering shadow edges.
   */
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

    if (this.lantern) {
      this.lantern.position.copy(pos);
      this.lantern.position.y += 2.45;
      this.lantern.position.z += 0.35;
    }
    if (pos.distanceToSquared(this.lightFocus) > 1) this.selectLocalLights(pos);
    if (this.particles) (this.particles.userData.center as THREE.Vector3).copy(pos);
    this.fillLight.target.position.copy(pos);
    this.fillLight.position.copy(pos).add(this.fillOffset);
    this.fillLight.target.updateMatrixWorld();
  }

  public setQuality(quality: GraphicsQuality): void {
    const profile = GRAPHICS_PROFILES[quality];
    const shadowRes = Math.max(512, Math.min(profile.shadowSize, this.core.renderer.capabilities.maxTextureSize));
    this.sunLight.castShadow = profile.shadowSize > 0;
    if (this.sunLight.shadow.mapSize.x !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.selectLocalLights(this.sunLight.target.position, quality);
    const geo = this.particles?.geometry;
    if (geo) geo.setDrawRange(0, Math.round(geo.getAttribute('position').count * profile.particles));
  }

  public setPropLights(lights: THREE.PointLight[]): void {
    if (!lights.length && !this.propLights.length) return;
    this.propLights = lights;
    this.selectLocalLights(this.sunLight.target.position);
  }

  private selectLocalLights(pos: THREE.Vector3, quality = this.core.getQuality()): void {
    this.lightFocus.copy(pos);
    const lights = this.propLights.length
      ? this.pointLightsGroup.children.concat(this.propLights)
      : this.pointLightsGroup.children;
    const budget = GRAPHICS_PROFILES[quality].pointLights;
    if (lights.length > budget) {
      // Use the lights near the player even in a long dungeon. A small bias
      // toward visible lights avoids alternating at the exact midpoint.
      const point = new THREE.Vector3();
      for (const light of lights) {
        const p = light.parent === this.pointLightsGroup ? light.position : light.getWorldPosition(point);
        light.userData.distanceScore = light === this.lantern ? -1 :
          p.distanceToSquared(pos) * (light.visible ? 0.94 : 1);
      }
      lights.sort((a, b) => a.userData.distanceScore - b.userData.distanceScore);
    }
    lights.forEach((light, i) => { light.visible = i < budget; });
  }

  private rebuildPointLights(meta: Jyx2SceneMeta | null | undefined, cave: boolean, center?: THREE.Vector3): void {
    this.pointLightsGroup.clear();
    this.lantern = undefined;
    const focus = center ?? this.sunLight.target.position;
    if (cave) {
      const lantern = new THREE.PointLight('#ffbf76',
        meta?.isBattle ? 2.85 : 1.65, meta?.isBattle ? 7.5 : 5.8, 1.45);
      lantern.position.copy(focus);
      lantern.position.y += 2.45;
      lantern.position.z += 0.35;
      this.lantern = lantern;
      this.pointLightsGroup.add(lantern);
    }
    for (const l of meta?.lights ?? []) {
      if (l.type !== 'point') continue;
      const pl = new THREE.PointLight(
        l.color || '#ffae66',
        Math.min(4.2, l.intensity * 1.15),
        Math.max(5, l.range * 1.8),
        1.5
      );
      pl.position.set(l.position.x, l.position.y, l.position.z);
      this.pointLightsGroup.add(pl);
    }
    this.selectLocalLights(focus);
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
    if (this.particles) {
      this.root.remove(this.particles);
      this.particles.geometry.dispose();
      (this.particles.material as THREE.Material).dispose();
      this.particles = null;
    }
    // Authored trees emit the matching petals in LandscapeDetails.
    if (preset.particleMode === 'motes' || preset.particleMode === 'blossom') {
      this.particleVelocities = null;
      return;
    }
    const count = preset.particleCount;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = center.x + (Math.random() - 0.5) * span * 2;
      positions[i * 3 + 1] = center.y + Math.random() * 14 + 0.5;
      positions[i * 3 + 2] = center.z + (Math.random() - 0.5) * span * 2;
      velocities[i * 3] = (Math.random() - 0.5) * 0.35;
      velocities[i * 3 + 1] =
        preset.particleMode === 'embers'
          ? 0.4 + Math.random() * 0.6
          : preset.particleMode === 'snow'
            ? -(0.6 + Math.random() * 0.8)
            : -(0.18 + Math.random() * 0.25);
      velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setDrawRange(0, Math.round(count * GRAPHICS_PROFILES[this.core.getQuality()].particles));
    const mat = new THREE.PointsMaterial({
      color: preset.particleColor,
      map: getSoftParticleTexture(),
      alphaTest: 0.02,
      size: preset.particleMode === 'snow' ? 0.21 : preset.particleMode === 'firefly' ? 0.115 : 0.13,
      transparent: true,
      opacity: preset.isNight ? 0.82 : 0.55,
      blending:
        preset.particleMode === 'firefly' || preset.particleMode === 'embers'
          ? THREE.AdditiveBlending
          : THREE.NormalBlending,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geo, mat);
    this.particles.userData = { center: center.clone(), span };
    this.particles.frustumCulled = false;
    this.particleVelocities = velocities;
    this.root.add(this.particles);
  }

  public update(dt: number, elapsed: number): void {
    if (!this.particles || !this.particleVelocities) return;
    const attr = this.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const vel = this.particleVelocities;
    const { center, span } = this.particles.userData as { center: THREE.Vector3; span: number };
    const isUp = this.activePreset.particleMode === 'embers';

    for (let i = 0; i < attr.count; i++) {
      const ix = i * 3;
      arr[ix] += (vel[ix] + Math.sin(elapsed * 0.8 + i) * 0.14 * this.windStrength) * dt;
      arr[ix + 1] += vel[ix + 1] * dt;
      arr[ix + 2] += (vel[ix + 2] + Math.cos(elapsed * 0.7 + i) * 0.14) * dt;

      for (let k = 0; k <= 2; k += 2) {
        const base = k === 0 ? center.x : center.z;
        const d = arr[ix + k] - base;
        if (Math.abs(d) > span) arr[ix + k] -= 2 * span * Math.round(d / (2 * span));
      }
      if (isUp && arr[ix + 1] > center.y + 15) {
        arr[ix + 1] = center.y + 0.3;
      } else if (!isUp && arr[ix + 1] < center.y + 0.1) {
        arr[ix + 1] = center.y + 14.5;
        arr[ix] = center.x + (Math.random() - 0.5) * span * 2;
        arr[ix + 2] = center.z + (Math.random() - 0.5) * span * 2;
      }
    }
    attr.needsUpdate = true;
  }

  public dispose(): void {
    this.core.scene.remove(this.root);
    this.sunLight.dispose();
    this.clearHorizon();
    this.particles?.geometry.dispose();
    if (this.particles) (this.particles.material as THREE.Material).dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.iblDome.geometry.dispose();
    (this.iblDome.material as THREE.Material).dispose();
  }
}
