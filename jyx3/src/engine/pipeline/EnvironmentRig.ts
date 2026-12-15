import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { SceneTheme } from '../../core/schema/modSchema';
import type { EngineCore } from '../core/EngineCore';
import type { PostProcessingPipeline } from '../core/PostProcessingPipeline';
import type { Jyx2SceneMeta, SceneAtmosphereOverrides } from '../core/types';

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
    sunElevation: 38,
    sunAzimuth: 145,
    sunColor: '#fff1d4',
    sunIntensity: 1.65,
    skyColor: '#9ecae6',
    groundColor: '#4c5933',
    hemiIntensity: 0.72,
    fogColor: '#b7ced6',
    fogDensity: 0.0024,
    mountainFarColor: '#7ca0b8',
    mountainNearColor: '#48665e',
    skirtGroundColor: '#66762a',
    grassTint: '#6c8432',
    gradeTint: '#fffcf4',
    gradeShadow: '#8ea4ba',
    turbidity: 4.5,
    rayleigh: 1.5,
    particleColor: '#f7e5a8',
    particleCount: 110,
    particleMode: 'motes',
    isNight: false,
  },
  bamboo: {
    sunElevation: 34,
    sunAzimuth: 125,
    sunColor: '#e9f6d4',
    sunIntensity: 1.55,
    skyColor: '#98c7b8',
    groundColor: '#355032',
    hemiIntensity: 0.72,
    fogColor: '#9dc2b3',
    fogDensity: 0.0036,
    mountainFarColor: '#6f9b8d',
    mountainNearColor: '#2d5144',
    skirtGroundColor: '#567230',
    grassTint: '#64853d',
    gradeTint: '#f6fff4',
    gradeShadow: '#7aa398',
    turbidity: 6.0,
    rayleigh: 1.9,
    particleColor: '#a6dc82',
    particleCount: 140,
    particleMode: 'motes',
    isNight: false,
  },
  manor: {
    sunElevation: 28,
    sunAzimuth: 160,
    sunColor: '#ffe3bd',
    sunIntensity: 1.38,
    skyColor: '#adc6df',
    groundColor: '#52493f',
    hemiIntensity: 0.58,
    fogColor: '#c3b8b0',
    fogDensity: 0.0022,
    mountainFarColor: '#8d9cb4',
    mountainNearColor: '#545b70',
    skirtGroundColor: '#5c6638',
    grassTint: '#6e8340',
    gradeTint: '#fff5e9',
    gradeShadow: '#8f98b8',
    turbidity: 5.5,
    rayleigh: 1.7,
    particleColor: '#ffb7cf',
    particleCount: 150,
    particleMode: 'blossom',
    isNight: false,
  },
  world: {
    sunElevation: 44,
    sunAzimuth: 138,
    sunColor: '#fff4dd',
    sunIntensity: 1.65,
    skyColor: '#8dc1ea',
    groundColor: '#4e5d35',
    hemiIntensity: 0.72,
    fogColor: '#a9cce3',
    fogDensity: 0.0011,
    mountainFarColor: '#7ca8cc',
    mountainNearColor: '#48717a',
    skirtGroundColor: '#66762a',
    grassTint: '#6f8736',
    gradeTint: '#fffdf7',
    gradeShadow: '#8ba4bf',
    turbidity: 3.8,
    rayleigh: 1.35,
    particleColor: '#fff6d6',
    particleCount: 80,
    particleMode: 'motes',
    isNight: false,
  },
  snow: {
    sunElevation: 32,
    sunAzimuth: 140,
    sunColor: '#eff7ff',
    sunIntensity: 1.3,
    skyColor: '#c7dce9',
    groundColor: '#7e93a2',
    hemiIntensity: 0.78,
    fogColor: '#cbdbe5',
    fogDensity: 0.0038,
    mountainFarColor: '#9eb6c7',
    mountainNearColor: '#678094',
    skirtGroundColor: '#9db1be',
    grassTint: '#91a8a2',
    gradeTint: '#f5fbff',
    gradeShadow: '#88a7c7',
    turbidity: 2.4,
    rayleigh: 1.1,
    particleColor: '#ffffff',
    particleCount: 300,
    particleMode: 'snow',
    isNight: false,
  },
  night_inn: {
    sunElevation: 6,
    sunAzimuth: 165,
    sunColor: '#8ba8e0',
    sunIntensity: 0.9,
    skyColor: '#253352',
    groundColor: '#281f1a',
    hemiIntensity: 0.56,
    fogColor: '#1d2638',
    fogDensity: 0.0034,
    mountainFarColor: '#222d44',
    mountainNearColor: '#161e2e',
    skirtGroundColor: '#2a3320',
    grassTint: '#415130',
    gradeTint: '#ffd9b3',
    gradeShadow: '#647aa8',
    turbidity: 9.0,
    rayleigh: 2.4,
    particleColor: '#ffd468',
    particleCount: 140,
    particleMode: 'firefly',
    isNight: true,
  },
  altar: {
    sunElevation: 11,
    sunAzimuth: 190,
    sunColor: '#ffaa78',
    sunIntensity: 1.05,
    skyColor: '#3b243f',
    groundColor: '#26181f',
    hemiIntensity: 0.52,
    fogColor: '#26182c',
    fogDensity: 0.0042,
    mountainFarColor: '#36213f',
    mountainNearColor: '#221329',
    skirtGroundColor: '#2e2420',
    grassTint: '#4a3d2e',
    gradeTint: '#ffe0c4',
    gradeShadow: '#7b6399',
    turbidity: 10.0,
    rayleigh: 2.8,
    particleColor: '#ff7b3b',
    particleCount: 180,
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
        // Mist gradient toward base of mountain range (classic Guohua ink wash fade)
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
  private horizonGroup = new THREE.Group();
  private particles: THREE.Points | null = null;
  private particleVelocities: Float32Array | null = null;

  private sunDir = new THREE.Vector3(0.45, 0.75, 0.45).normalize();
  private sunOffset = new THREE.Vector3(24, 38, 22);
  private currentTheme: SceneTheme = 'village';
  private activePreset: ThemeAtmospherePreset = THEME_PRESETS.village;
  private overrides: SceneAtmosphereOverrides = {};
  private windStrength = 1.0;

  constructor(core: EngineCore, post: PostProcessingPipeline) {
    this.core = core;
    this.post = post;
    this.root.name = 'NativeEnvironmentRig';
    this.core.scene.add(this.root);

    this.sky = new Sky();
    this.sky.scale.setScalar(1800);
    this.root.add(this.sky);

    // Smooth bounded gradient dome for PMREM IBL (avoids blinding HDR solar disc spikes in Sky)
    this.iblDome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          uSkyTop: { value: new THREE.Color('#6ba6d9') },
          uSkyHorizon: { value: new THREE.Color('#b8d4e6') },
          uGround: { value: new THREE.Color('#4a5932') },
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

    this.hemiLight = new THREE.HemisphereLight('#9ecae6', '#56643a', 0.95);
    this.root.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff1d4', 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.04;
    this.sunLight.shadow.radius = 2.6;
    const d = 42;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 165;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.root.add(this.sunLight);
    this.root.add(this.sunLight.target);

    // Subtle cool sky bounce / back-rim fill directional light
    this.fillLight = new THREE.DirectionalLight('#8ebde8', 0.45);
    this.fillLight.position.set(-28, 16, -24);
    this.root.add(this.fillLight);

    this.root.add(this.pointLightsGroup);
    this.root.add(this.horizonGroup);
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

    const meta = opts.sceneMeta;
    const elev = this.overrides.sunElevation ?? preset.sunElevation;
    const azim = this.overrides.sunAzimuth ?? preset.sunAzimuth;
    const phi = THREE.MathUtils.degToRad(90 - elev);
    const theta = THREE.MathUtils.degToRad(azim);
    this.sunDir.setFromSphericalCoords(1, phi, theta).normalize();

    // Respect real Unity key sun direction when present and user hasn't overridden azimuth
    const dirLights = (meta?.lights || []).filter((l) => l.type === 'directional');
    const unityPrimary =
      dirLights.find((l) => l.castShadows === true) ?? dirLights[0];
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
        // Keep sun comfortably above horizon unless night theme
        if (!preset.isNight && uVec.y < 0.25) uVec.y = 0.42;
        this.sunDir.copy(uVec.normalize());
      }
      if (unityPrimary.color) {
        this.sunLight.color.set(unityPrimary.color);
      } else {
        this.sunLight.color.set(preset.sunColor);
      }
      this.sunLight.intensity = Math.min(1.55, Math.max(0.7, unityPrimary.intensity * 0.95));
    } else {
      this.sunLight.color.set(preset.sunColor);
      this.sunLight.intensity = preset.sunIntensity;
    }

    this.sunOffset.copy(this.sunDir).multiplyScalar(56);
    this.sunLight.position.copy(this.sunOffset);

    this.hemiLight.color.set(meta?.ambient?.sky || preset.skyColor);
    this.hemiLight.groundColor.set(meta?.ambient?.ground || preset.groundColor);
    this.hemiLight.intensity = preset.hemiIntensity;

    // Configure visible Sky dome & smooth gradient PMREM IBL
    this.sky.visible = true;
    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['turbidity'].value = preset.turbidity;
    skyUniforms['rayleigh'].value = preset.rayleigh;
    skyUniforms['mieCoefficient'].value = 0.004;
    skyUniforms['mieDirectionalG'].value = 0.8;
    skyUniforms['sunPosition'].value.copy(this.sunDir);

    const domeMat = this.iblDome.material as THREE.ShaderMaterial;
    domeMat.uniforms.uSkyTop.value.set(preset.skyColor);
    domeMat.uniforms.uSkyHorizon.value.set(preset.fogColor);
    domeMat.uniforms.uGround.value.set(preset.groundColor);

    const envTarget = this.core.pmrem.fromScene(this.skyScene, 0.04);
    this.core.setEnvironmentTarget(envTarget);
    this.core.scene.environmentIntensity = preset.isNight ? 0.35 : 0.45;

    if (meta?.skybox?.baseUrl && opts.isWorldMap) {
      // BigMap uses real Three.js Sky dome + fog blend cleanly to distant ocean
      this.core.scene.background = null;
    } else {
      this.core.scene.background = null;
    }

    // Fog & exposure & post-processing grading
    const fogDensity =
      this.overrides.fogDensity ??
      (opts.isWorldMap ? 0.0012 : Math.min(0.006, Math.max(0.0018, preset.fogDensity)));
    this.core.scene.fog = new THREE.FogExp2(
      new THREE.Color(preset.fogColor).getHex(),
      fogDensity
    );
    this.core.setExposure(this.overrides.exposure ?? (preset.isNight ? 0.95 : 1.0));
    this.post.setBloomStrength(this.overrides.bloomStrength);
    this.post.setColorGrade({
      tint: preset.gradeTint,
      shadowTint: preset.gradeShadow,
      contrast: 1.05,
      saturation: 1.08,
      vignette: preset.isNight ? 0.22 : 0.12,
    });
    this.windStrength = this.overrides.windStrength ?? 1.0;

    // Scene point lights from metadata (lanterns, braziers)
    this.rebuildPointLights(meta);

    // Distant Shanshui mountains horizon rings
    const center = opts.center ?? new THREE.Vector3(opts.isWorldMap ? -240 : 0, 0, opts.isWorldMap ? 240 : 0);
    this.rebuildHorizon(center, opts.isWorldMap ? 680 : 190, preset);

    // Atmospheric weather/ambient particles
    this.rebuildParticles(center, opts.isWorldMap ? 90 : 32, preset);
  }

  public setOverrides(overrides: SceneAtmosphereOverrides, center?: THREE.Vector3): void {
    this.overrides = { ...overrides };
    this.applySceneAtmosphere(overrides.theme ?? this.currentTheme, {
      center,
      overrides: this.overrides,
    });
  }

  public followFocusPoint(pos: THREE.Vector3): void {
    this.sunLight.target.position.copy(pos);
    this.sunLight.position.copy(pos).add(this.sunOffset);
    this.sunLight.target.updateMatrixWorld();
  }

  public setShadowQuality(shadowRes: number, enabled: boolean): void {
    this.sunLight.castShadow = enabled;
    if (this.sunLight.shadow.mapSize.x !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  private rebuildPointLights(meta?: Jyx2SceneMeta | null): void {
    while (this.pointLightsGroup.children.length > 0) {
      this.pointLightsGroup.remove(this.pointLightsGroup.children[0]);
    }
    if (!meta?.lights) return;
    let added = 0;
    for (const l of meta.lights) {
      if (l.type !== 'point' || added >= 10) continue;
      added++;
      const pl = new THREE.PointLight(
        l.color || '#ffae66',
        Math.min(4.2, l.intensity * 1.15),
        Math.max(5, l.range * 1.8),
        1.5
      );
      pl.position.set(l.position.x, l.position.y, l.position.z);
      this.pointLightsGroup.add(pl);
    }
  }

  private rebuildHorizon(
    center: THREE.Vector3,
    baseRadius: number,
    preset: ThemeAtmospherePreset
  ): void {
    while (this.horizonGroup.children.length > 0) {
      const c = this.horizonGroup.children[0] as THREE.Mesh;
      this.horizonGroup.remove(c);
      c.geometry.dispose();
      (c.material as THREE.Material).dispose();
    }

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
    const count = this.core.getQuality() === 'low' ? Math.floor(preset.particleCount * 0.4) : preset.particleCount;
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
            : -(0.12 + Math.random() * 0.25);
      velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: preset.particleColor,
      size: preset.particleMode === 'snow' ? 0.22 : preset.particleMode === 'firefly' ? 0.2 : 0.16,
      transparent: true,
      opacity: preset.isNight ? 0.82 : 0.62,
      blending: preset.particleMode === 'firefly' || preset.particleMode === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geo, mat);
    this.particles.userData = { center: center.clone(), span };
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
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.iblDome.geometry.dispose();
    (this.iblDome.material as THREE.Material).dispose();
  }
}
