import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { EngineCore } from './EngineCore';
import type { GraphicsQuality } from './types';

const WuxiaColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new THREE.Color(1.0, 0.99, 0.96) },
    uShadowTint: { value: new THREE.Color(0.92, 0.96, 1.03) },
    uContrast: { value: 1.05 },
    uSaturation: { value: 1.08 },
    uVignette: { value: 0.14 },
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
    uniform vec3 uTint;
    uniform vec3 uShadowTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = clamp(tex.rgb, vec3(0.0), vec3(8.0));

      // Filmic saturation boost before tone mapping (linear HDR space)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // Gentle shadow/highlight split tone for inked Jianghu depth
      float hiFactor = clamp(luma / (luma + 0.55), 0.0, 1.0);
      col *= mix(uShadowTint, uTint, hiFactor);

      // Soft midtone contrast curve preserving HDR values > 1.0
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);

      // Subtle atmospheric edge vignette
      vec2 centered = vUv - 0.5;
      float distSq = dot(centered, centered);
      float vig = clamp(1.0 - distSq * uVignette * 2.2, 0.58, 1.0);
      col *= vig;

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

/**
 * Three.js Native HDR Post-Processing Pipeline:
 * HalfFloat MSAA RenderTarget -> RenderPass -> UnrealBloomPass -> WuxiaColorGradePass -> OutputPass.
 */
export class PostProcessingPipeline {
  private core: EngineCore;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private outputPass: OutputPass;
  private customBloomStrength: number | null = null;
  private quality: GraphicsQuality;
  private unsubResize: () => void;

  constructor(core: EngineCore, quality: GraphicsQuality = 'high') {
    this.core = core;
    this.quality = quality;

    const w = Math.max(1, core.container.clientWidth);
    const h = Math.max(1, core.container.clientHeight);
    const renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: quality === 'low' ? 0 : 4,
    });

    this.composer = new EffectComposer(core.renderer, renderTarget);
    this.composer.setPixelRatio(core.renderer.getPixelRatio());
    this.composer.setSize(w, h);

    this.renderPass = new RenderPass(core.scene, core.camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      quality === 'high' ? 0.15 : quality === 'medium' ? 0.08 : 0.0,
      0.38,
      1.22
    );
    this.bloomPass.enabled = quality !== 'low';
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(WuxiaColorGradeShader);
    this.composer.addPass(this.gradePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.unsubResize = core.onResizeCallback((nw, nh) => this.resize(nw, nh));
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    if (this.customBloomStrength === null) {
      this.bloomPass.strength = quality === 'high' ? 0.15 : quality === 'medium' ? 0.08 : 0.0;
    }
    this.bloomPass.enabled = quality !== 'low' && this.bloomPass.strength > 0.005;
    this.composer.setPixelRatio(this.core.renderer.getPixelRatio());
    const w = Math.max(1, this.core.container.clientWidth);
    const h = Math.max(1, this.core.container.clientHeight);
    this.resize(w, h);
  }

  public setBloomStrength(strength: number | undefined): void {
    if (strength === undefined) {
      this.customBloomStrength = null;
      this.bloomPass.strength =
        this.quality === 'high' ? 0.15 : this.quality === 'medium' ? 0.08 : 0.0;
    } else {
      this.customBloomStrength = strength;
      this.bloomPass.strength = Math.max(0, Math.min(1.5, strength));
    }
    this.bloomPass.enabled = this.bloomPass.strength > 0.005;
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
    this.composer.setPixelRatio(this.core.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  public render(): void {
    if (this.quality === 'low' && this.customBloomStrength === null) {
      this.core.renderer.render(this.core.scene, this.core.camera);
      return;
    }
    this.composer.render();
  }

  public dispose(): void {
    this.unsubResize();
    this.bloomPass.dispose();
    this.composer.dispose();
  }
}
