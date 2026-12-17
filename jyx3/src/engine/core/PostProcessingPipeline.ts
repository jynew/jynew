import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { EngineCore } from './EngineCore';
import { GRAPHICS_PROFILES } from './graphicsQuality';
import type { GraphicsQuality } from './types';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

// Extract soft light into a quarter-width target. Four bilinear taps cover a 4x4
// footprint, so narrow emissive edges stay stable while the camera moves.
const extractLight = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec2 uPixel;
  vec3 bright(vec2 offset) {
    vec3 c = texture2D(tScene, vUv + offset * uPixel).rgb;
    float peak = max(c.r, max(c.g, c.b));
    return min(c, vec3(4.)) * smoothstep(0.68, 1.48, peak);
  }
  void main() {
    gl_FragColor = vec4(0.25 * (bright(vec2(-1., -1.)) + bright(vec2(1., -1.))
      + bright(vec2(-1., 1.)) + bright(vec2(1., 1.))), 1.);
  }
`;

const gradeScene = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec2 uPixel;
  uniform float uExposure, uContrast, uSaturation, uVignette;
  uniform vec3 uTint, uShadowTint;
  #if CONTACT_SAMPLES > 0
    uniform sampler2D tDepth;
    uniform vec3 uCamera;
    float eyeDepth(vec2 p) {
      float z = texture2D(tDepth, p).x;
      return uCamera.x * uCamera.y / mix(uCamera.y, uCamera.x, z);
    }
    // Opposing samples cancel the slope of a flat surface. Limit both range
    // and projected radius to avoid dark halos around foreground silhouettes.
    float crease(float z, vec2 d, float radius) {
      vec2 dz = z - vec2(eyeDepth(vUv + d), eyeDepth(vUv - d));
      vec2 a = dz / sqrt(dz * dz + radius * radius);
      float cutoff = 1. - smoothstep(1.75, 4., max(abs(dz.x), abs(dz.y)) / radius);
      return max(0., a.x + a.y - 0.09) * cutoff;
    }
    float contact() {
      float z = eyeDepth(vUv);
      float r = clamp(0.012 * z, 0.08, 0.4);
      vec2 d = uPixel * clamp(uCamera.z * r / z, 2., 11.);
      float ao = crease(z, d * vec2(0.92, 0.39), r)
        + crease(z, d * vec2(-0.8, 0.6), r)
        + crease(z, d * vec2(0.12, -0.99), r);
      #if CONTACT_SAMPLES > 6
        ao += crease(z, d * vec2(0.41, -0.08), r * 0.42)
          + crease(z, d * vec2(-0.14, 0.39), r * 0.42)
          + crease(z, d * vec2(-0.27, -0.31), r * 0.42);
        ao *= 0.5;
      #endif
      return 1. - min(0.34, ao * 0.16);
    }
  #endif
  #ifdef BLOOM
    uniform sampler2D tLight;
    uniform float uBloom;
    vec3 glow() {
      vec2 d = uPixel * 4.;
      vec3 v = texture2D(tLight, vUv).rgb * 2.;
      v += texture2D(tLight, vUv + d * vec2(1.5, 0.45)).rgb;
      v += texture2D(tLight, vUv - d * vec2(1.5, 0.45)).rgb;
      v += texture2D(tLight, vUv + d * vec2(0.45, -1.5)).rgb;
      v += texture2D(tLight, vUv - d * vec2(0.45, -1.5)).rgb;
      return v * (uBloom / 6.);
    }
  #endif
  void main() {
    vec3 c = max(texture2D(tScene, vUv).rgb, vec3(0.));
    #if CONTACT_SAMPLES > 0
      c *= contact();
    #endif
    #ifdef BLOOM
      if (uBloom > 0.) c += glow();
    #endif
    c *= uExposure;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(vec3(0.), mix(vec3(luma), c, uSaturation));
    c *= mix(uShadowTint, uTint, smoothstep(0.025, 0.46, luma));
    c = max(vec3(0.), (c - 0.16) * uContrast + 0.16);
    // Soft shoulder below display white retains folds in pale robes and snow.
    vec3 peak = max(c - 0.72, vec3(0.));
    c = c - peak + peak / (1. + peak * 3.57);
    vec2 uv = vUv - 0.5;
    c *= 1. - uVignette * smoothstep(0.05, 0.54, dot(uv, uv));
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }
`;

/** All tiers share the same linear lighting, exposure and display conversion.
 * Only the scene needs full resolution or MSAA. No second full-sized HDR buffer. */
export class PostProcessingPipeline {
  private sceneTarget!: THREE.WebGLRenderTarget;
  private lightTarget: THREE.WebGLRenderTarget | null = null;
  private readonly quad = new FullScreenQuad();
  private readonly grade = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: gradeScene, depthTest: false, depthWrite: false,
    uniforms: {
      tScene: { value: null }, tLight: { value: null }, tDepth: { value: null },
      uPixel: { value: new THREE.Vector2() }, uCamera: { value: new THREE.Vector3() },
      uExposure: { value: 1 }, uContrast: { value: 1 }, uSaturation: { value: 1 },
      uTint: { value: new THREE.Color() }, uShadowTint: { value: new THREE.Color() },
      uVignette: { value: 0 }, uBloom: { value: 0 },
    },
  });
  private readonly extract = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: extractLight, depthTest: false, depthWrite: false,
    uniforms: { tScene: this.grade.uniforms.tScene, uPixel: this.grade.uniforms.uPixel },
  });
  private quality?: GraphicsQuality;
  private customBloomStrength?: number;
  private defaultBloomStrength = 0.14;
  private readonly unsubResize: () => void;

  constructor(private readonly core: EngineCore, quality: GraphicsQuality = core.getQuality()) {
    this.setQuality(quality);
    this.unsubResize = core.onResizeCallback(() => this.resize());
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    const { renderer } = this.core;
    const profile = GRAPHICS_PROFILES[quality];
    const hdr = profile.bloom && (renderer.extensions.has('EXT_color_buffer_float')
      || renderer.extensions.has('EXT_color_buffer_half_float'));
    const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    // MAX_SAMPLES describes the device, not each attachment format. Some
    // mobile GPUs can render RGBA16F yet only multisample 8-bit targets.
    let samples = Math.min(renderer.capabilities.maxSamples, profile.samples);
    if (samples > 0) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const supported = (format: number): Int32Array =>
        gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? new Int32Array();
      const depth = supported(gl.DEPTH_COMPONENT24);
      const color = supported(hdr ? gl.RGBA16F : gl.RGBA8);
      samples = color.find(n => n <= samples && depth.includes(n)) ?? 0;
    }
    const depthTexture = profile.contactSamples
      ? new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) : null;
    // Recreate attachments when switching formats/sample counts even at fixed size.
    this.sceneTarget?.dispose();
    this.lightTarget?.dispose();
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
      type, samples,
      depthTexture, resolveDepthBuffer: !!depthTexture,
    });
    this.lightTarget = hdr ? new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false }) : null;
    this.grade.defines = { CONTACT_SAMPLES: profile.contactSamples, ...(hdr ? { BLOOM: 1 } : {}) };
    this.grade.needsUpdate = true;
    this.grade.uniforms.tScene.value = this.sceneTarget.texture;
    this.grade.uniforms.tDepth.value = depthTexture;
    this.grade.uniforms.tLight.value = this.lightTarget?.texture ?? null;
    this.resize();
  }

  public get samples(): number {
    return this.sceneTarget.samples;
  }

  public setDefaultBloomStrength(strength: number): void {
    this.defaultBloomStrength = THREE.MathUtils.clamp(strength, 0, 0.6);
  }

  public setBloomStrength(strength: number | undefined): void {
    this.customBloomStrength = strength === undefined ? undefined : THREE.MathUtils.clamp(strength, 0, 1.5);
  }

  public setColorGrade(opts: {
    tint?: string;
    shadowTint?: string;
    contrast?: number;
    saturation?: number;
    vignette?: number;
  }): void {
    const u = this.grade.uniforms;
    if (opts.tint) u.uTint.value.set(opts.tint);
    if (opts.shadowTint) u.uShadowTint.value.set(opts.shadowTint);
    if (opts.contrast !== undefined) u.uContrast.value = opts.contrast;
    if (opts.saturation !== undefined) u.uSaturation.value = opts.saturation;
    if (opts.vignette !== undefined) u.uVignette.value = opts.vignette;
  }

  private resize(): void {
    const { width, height } = this.core.renderer.domElement;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.sceneTarget.setSize(w, h);
    this.lightTarget?.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
    this.grade.uniforms.uPixel.value.set(1 / w, 1 / h);
  }

  public render(): void {
    const { renderer, scene, camera } = this.core;
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera);
    const strength = this.customBloomStrength ?? this.defaultBloomStrength;
    if (this.lightTarget && strength > 0) {
      renderer.setRenderTarget(this.lightTarget);
      this.quad.material = this.extract;
      this.quad.render(renderer);
    }
    const u = this.grade.uniforms;
    u.uCamera.value.set(camera.near, camera.far, this.sceneTarget.height * camera.projectionMatrix.elements[5] * 0.5);
    u.uExposure.value = this.core.getExposure();
    u.uBloom.value = strength;
    renderer.setRenderTarget(null);
    this.quad.material = this.grade;
    this.quad.render(renderer);
  }

  public dispose(): void {
    this.unsubResize();
    this.sceneTarget.dispose();
    this.lightTarget?.dispose();
    this.extract.dispose();
    this.grade.dispose();
    this.quad.dispose();
  }
}
