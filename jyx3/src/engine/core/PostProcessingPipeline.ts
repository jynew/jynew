import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { MAX_RENDER_HEIGHT, MAX_RENDER_WIDTH, type EngineCore } from './EngineCore';
import type { GraphicsQuality } from './types';

const WuxiaColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.0 },
    uTint: { value: new THREE.Color(1.0, 1.0, 1.0) },
    uShadowTint: { value: new THREE.Color(1.0, 1.0, 1.0) },
    uContrast: { value: 1.0 },
    uSaturation: { value: 1.0 },
    uVignette: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform vec3 uTint;
    uniform vec3 uShadowTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = max(vec3(0.0), tex.rgb) * uExposure;

      // Unity PostProcess ColorGrading (Linear space): vivid saturation without crushing blacks
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      if (abs(uSaturation - 1.0) > 0.001) {
        col = max(vec3(0.0), mix(vec3(luma), col, uSaturation));
      }

      float hiFactor = clamp(luma / (luma + 0.45), 0.0, 1.0);
      col *= mix(uShadowTint, uTint, hiFactor);

      // Perceptual sRGB midtone contrast (preserves linear black point & HDR headroom)
      if (abs(uContrast - 1.0) > 0.001) {
        vec3 ldr = clamp(col, vec3(0.0), vec3(1.0));
        vec3 hdrAbove = max(vec3(0.0), col - vec3(1.0));
        vec3 srgb = pow(ldr, vec3(1.0 / 2.2));
        srgb = clamp((srgb - 0.5) * uContrast + 0.5, 0.0, 1.0);
        col = pow(srgb, vec3(2.2)) + hdrAbove;
      }

      // Soft highlight shoulder above 1.05 so crisp sunlit LDR matches Unity 1:1
      vec3 excess = max(vec3(0.0), col - vec3(1.05));
      col = col - excess + excess / (1.0 + excess * 0.85);

      // Subtle Unity Vignette (only when non-zero)
      if (uVignette > 0.001) {
        vec2 centered = vUv - 0.5;
        float distSq = dot(centered, centered);
        float vig = clamp(1.0 - distSq * uVignette * 1.4, 0.72, 1.0);
        col *= vig;
      }

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

/**
 * 1:1 Unity Post-Processing Stack v2 equivalent:
 * 4x MSAA HalfFloat RenderTarget -> RenderPass -> High-threshold UnrealBloomPass -> WuxiaColorGradePass -> OutputPass.
 */
export class PostProcessingPipeline {
  private core: EngineCore;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private outputPass: OutputPass;
  private customBloomStrength: number | null = null;
  private defaultBloomStrength = 0.14;
  private quality: GraphicsQuality;
  private unsubResize: () => void;
  private unsubExposure: () => void;

  constructor(core: EngineCore, quality: GraphicsQuality = 'extreme') {
    this.core = core;
    this.quality = quality;

    const w = Math.max(1, core.container.clientWidth);
    const h = Math.max(1, core.container.clientHeight);
    const pr = core.renderer.getPixelRatio();
    const bufW = Math.max(1, Math.min(MAX_RENDER_WIDTH, Math.floor(w * pr)));
    const bufH = Math.max(1, Math.min(MAX_RENDER_HEIGHT, Math.floor(h * pr)));
    const samples = quality === 'low' ? 0 : quality === 'medium' ? 2 : 4;
    const renderTarget = new THREE.WebGLRenderTarget(bufW, bufH, {
      type: THREE.HalfFloatType,
      samples,
    });

    this.composer = new EffectComposer(core.renderer, renderTarget);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);

    this.renderPass = new RenderPass(core.scene, core.camera);
    this.composer.addPass(this.renderPass);

    // High threshold 1.25 so only true emissives / water sun glints / night lanterns bloom
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(bufW, bufH),
      quality === 'low' ? 0.0 : this.defaultBloomStrength,
      0.38,
      1.25
    );
    this.bloomPass.enabled = quality !== 'low' && this.defaultBloomStrength > 0.005;
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(WuxiaColorGradeShader);
    this.gradePass.uniforms.uExposure.value = core.getExposure();
    this.composer.addPass(this.gradePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.unsubResize = core.onResizeCallback((nw, nh) => this.resize(nw, nh));
    this.unsubExposure = core.onExposureCallback((exp) => {
      this.gradePass.uniforms.uExposure.value = exp;
    });
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const samples = quality === 'low' ? 0 : quality === 'medium' ? 2 : 4;
    if (this.composer.renderTarget1.samples !== samples) {
      this.composer.renderTarget1.samples = samples;
      this.composer.renderTarget2.samples = samples;
    }
    if (this.customBloomStrength === null) {
      this.bloomPass.strength = quality === 'low' ? 0.0 : this.defaultBloomStrength;
    }
    this.bloomPass.enabled = quality !== 'low' && this.bloomPass.strength > 0.005;
    const w = Math.max(1, this.core.container.clientWidth);
    const h = Math.max(1, this.core.container.clientHeight);
    this.resize(w, h);
  }

  public setDefaultBloomStrength(strength: number): void {
    this.defaultBloomStrength = Math.max(0, Math.min(0.6, strength));
    if (this.customBloomStrength === null) {
      this.bloomPass.strength =
        this.quality === 'low' ? 0.0 : this.defaultBloomStrength;
      this.bloomPass.enabled =
        this.quality !== 'low' && this.bloomPass.strength > 0.005;
    }
  }

  public setBloomStrength(strength: number | undefined): void {
    if (strength === undefined) {
      this.customBloomStrength = null;
      this.bloomPass.strength =
        this.quality === 'low' ? 0.0 : this.defaultBloomStrength;
    } else {
      this.customBloomStrength = strength;
      this.bloomPass.strength = Math.max(0, Math.min(1.5, strength));
    }
    this.bloomPass.enabled = this.quality !== 'low' && this.bloomPass.strength > 0.005;
  }

  public setColorGrade(opts: {
    tint?: string;
    shadowTint?: string;
    contrast?: number;
    saturation?: number;
    vignette?: number;
  }): void {
    if (opts.tint) this.gradePass.uniforms.uTint.value.set(opts.tint);
    if (opts.shadowTint) this.gradePass.uniforms.uShadowTint.value.set(opts.shadowTint);
    if (opts.contrast !== undefined) this.gradePass.uniforms.uContrast.value = opts.contrast;
    if (opts.saturation !== undefined) this.gradePass.uniforms.uSaturation.value = opts.saturation;
    if (opts.vignette !== undefined) this.gradePass.uniforms.uVignette.value = opts.vignette;
  }

  public resize(w: number, h: number): void {
    const pr = this.core.renderer.getPixelRatio();
    const bufW = Math.max(1, Math.min(MAX_RENDER_WIDTH, Math.floor(w * pr)));
    const bufH = Math.max(1, Math.min(MAX_RENDER_HEIGHT, Math.floor(h * pr)));
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(bufW, bufH);
  }

  public render(): void {
    if (this.quality === 'low') {
      this.core.renderer.render(this.core.scene, this.core.camera);
      return;
    }
    this.composer.render();
  }

  public dispose(): void {
    this.unsubResize();
    this.unsubExposure();
    this.bloomPass.dispose();
    this.composer.dispose();
  }
}
