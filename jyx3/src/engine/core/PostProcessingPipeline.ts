import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { SceneAtmosphere } from '../../core/schema/modSchema';
import { ambientPass, resolveAmbient } from './AmbientPass';
import type { EngineCore } from './EngineCore';
import { GRAPHICS_PROFILES } from './graphicsQuality';
import type { GraphicsQuality } from './types';

/** WebGLRenderer.compile recalculates the complete program key for every
 * object, even when hundreds of static instances use the same material.
 * Keep distinct vertex layouts, and let Three handle uncommon variants. */
export function visitShaderVariants(
  root: THREE.Object3D, camera: THREE.Camera, visit: (obj: THREE.Object3D) => void
): void {
  const seen = new Map<THREE.Material, number>();
  root.traverseVisible(obj => {
    if (!camera.layers.test(obj.layers)) return;
    const mesh = obj as THREE.Mesh;
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      if (mat.some(m => m.visible)) visit(obj);
      return;
    }
    if (!mat?.visible) return;
    if (mesh.isMesh && !(mesh as THREE.BatchedMesh).isBatchedMesh && !mesh.morphTargetInfluences) {
      const instanced = mesh as THREE.InstancedMesh;
      const attrs = mesh.geometry.attributes;
      if (!instanced.morphTexture) {
        const layout = (instanced.isInstancedMesh ? (instanced.instanceColor ? 2 : 1) : 0) |
          ((mesh as THREE.SkinnedMesh).isSkinnedMesh ? 4 : 0) |
          (attrs.tangent ? 8 : 0) | (attrs.color?.itemSize === 4 ? 16 : 0);
        const bit = 1 << layout;
        const variants = seen.get(mat) ?? 0;
        if (variants & bit) return;
        seen.set(mat, variants | bit);
      }
    }
    visit(obj);
  });
}

/**
 * The parallel compiler may still be linking a fallback tier that was never
 * drawn. ANGLE can query an already deleted program on a fast scene switch.
 * Only wait for unfinished links, once before releasing scene materials.
 */
export function finishPendingShaderLinks(renderer: THREE.WebGLRenderer, programs = renderer.info.programs): void {
  if (!programs?.length) return;
  const gl = renderer.getContext();
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  if (!parallel || gl.isContextLost()) return;
  for (const { program } of programs) {
    if (program && gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === false) {
      gl.getProgramParameter(program, gl.LINK_STATUS);
    }
  }
}

/**
 * Checks whether a render target's framebuffer is complete on the current WebGL context.
 * Returns `{ ok: true, status: 0 }` on minimal mock contexts without `checkFramebufferStatus`
 * so headless unit tests never trigger false fallbacks.
 */
export function verifyRenderTargetComplete(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget
): { ok: boolean; status: number } {
  const gl = renderer.getContext() as Partial<WebGL2RenderingContext> | null | undefined;
  if (!gl || typeof gl.checkFramebufferStatus !== 'function') {
    return { ok: true, status: 0 };
  }
  const prev = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER ?? 0x8d40);
    const complete = gl.FRAMEBUFFER_COMPLETE ?? 0x8cd5;
    return { ok: status === complete, status };
  } catch {
    return { ok: false, status: -1 };
  } finally {
    renderer.setRenderTarget(prev);
  }
}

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
  vec3 sanitizeFinite(vec3 v) {
    return vec3(
      (v.r >= -65504. && v.r <= 65504.) ? v.r : 0.,
      (v.g >= -65504. && v.g <= 65504.) ? v.g : 0.,
      (v.b >= -65504. && v.b <= 65504.) ? v.b : 0.
    );
  }
  vec3 bright(vec2 offset) {
    vec3 c = sanitizeFinite(texture2D(tScene, vUv + offset * uPixel).rgb);
    float peak = max(c.r, max(c.g, c.b));
    return min(max(c, vec3(0.)), vec3(4.)) * smoothstep(0.68, 1.48, peak);
  }
  void main() {
    gl_FragColor = vec4(0.25 * (bright(vec2(-1., -1.)) + bright(vec2(1., -1.))
      + bright(vec2(-1., 1.)) + bright(vec2(1., 1.))), 1.);
  }
`;

// A second lobe spreads small lanterns and emissive effects over a wider area.
const diffuseLight = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tLight;
  uniform vec2 uPixel;
  void main() {
    vec2 d = uPixel * 4.;
    vec3 light = texture2D(tLight, vUv).rgb * 3.;
    for (int i = 0; i < 10; ++i) {
      float fi = float(i) + .5;
      vec2 axis = vec2(cos(fi * 2.4), sin(fi * 2.4));
      light += texture2D(tLight, vUv + d * axis * sqrt(fi) * 1.68).rgb;
    }
    gl_FragColor = vec4(light / 13., 1.);
  }
`;

const gradeScene = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec2 uPixel;
  uniform float uExposure, uContrast, uSaturation, uVignette;
  uniform vec3 uTint, uShadowTint;
  uniform float uSharpness;
  #if AO_SAMPLES > 0
    uniform sampler2D tDepth;
    uniform vec3 uCamera;
    float eyeDepth(vec2 p) {
      float z = texture2D(tDepth, p).x;
      return uCamera.x * uCamera.y / mix(uCamera.y, uCamera.x, z);
    }
    ${resolveAmbient}
  #endif
  #if CONTACT_SAMPLES > 0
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
    uniform sampler2D tLight, tHalo;
    uniform float uBloom;
    vec3 glow() {
      vec2 d = uPixel * 4.;
      vec3 v = texture2D(tLight, vUv).rgb * 2.;
      v += texture2D(tLight, vUv + d * vec2(1.5, 0.45)).rgb;
      v += texture2D(tLight, vUv - d * vec2(1.5, 0.45)).rgb;
      v += texture2D(tLight, vUv + d * vec2(0.45, -1.5)).rgb;
      v += texture2D(tLight, vUv - d * vec2(0.45, -1.5)).rgb;
      return (v * .12 + texture2D(tHalo, vUv).rgb * .56) * uBloom;
    }
  #endif
  vec3 sanitizeFinite(vec3 v) {
    return vec3(
      (v.r >= -65504. && v.r <= 65504.) ? v.r : 0.,
      (v.g >= -65504. && v.g <= 65504.) ? v.g : 0.,
      (v.b >= -65504. && v.b <= 65504.) ? v.b : 0.
    );
  }
  void main() {
    vec4 surface = texture2D(tScene, vUv);
    vec3 c = max(sanitizeFinite(surface.rgb), vec3(0.));
    #if AO_SAMPLES > 0 || defined(EDGE_RESOLVE)
      vec3 e = texture2D(tScene, vUv + vec2(uPixel.x, 0.)).rgb;
      vec3 w = texture2D(tScene, vUv - vec2(uPixel.x, 0.)).rgb;
      vec3 n = texture2D(tScene, vUv + vec2(0., uPixel.y)).rgb;
      vec3 s = texture2D(tScene, vUv - vec2(0., uPixel.y)).rgb;
      float edge = 0.;
      #ifdef EDGE_RESOLVE
        // Reuse the sharpen neighbourhood. Filter along high-contrast staircase
        // edges in the existing resolve pass, preserving flat strokes and grain.
        const vec3 y = vec3(.2126, .7152, .0722);
        vec2 gradient = vec2(dot(e - w, y), dot(n - s, y));
        float contrast = length(gradient);
        edge = smoothstep(.09, .28, contrast / (.23 + dot(c, y)));
        if (edge > 0.) {
          vec2 tangent = vec2(-gradient.y, gradient.x) * uPixel * (.72 / contrast);
          vec3 a = texture2D(tScene, vUv - tangent).rgb;
          vec3 b = texture2D(tScene, vUv + tangent).rgb;
          c = mix(c, (a + b) * .5, .42 * edge);
        }
      #endif
      // Limit edge contrast to local albedo so outlines and white snow do not ring.
      vec3 bound = min(c * .22, vec3(.055));
      c += uSharpness * (1. - .75 * edge) * clamp(c - .25 * (e + w + n + s), -bound, bound);
    #endif
    #if AO_SAMPLES > 0
      c = illuminate(c, eyeDepth(vUv), surface.a);
    #endif
    #if CONTACT_SAMPLES > 0
      if (uOcclusion > 0.) c *= mix(1., contact(), min(1., uOcclusion) * .72 * surface.a);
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
  private haloTarget: THREE.WebGLRenderTarget | null = null;
  private ambientTarget: THREE.WebGLRenderTarget | null = null;
  private sun?: THREE.DirectionalLight;
  private shaftLength = 0;
  private readonly quad = new FullScreenQuad();
  private readonly grade = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: gradeScene, depthTest: false, depthWrite: false,
    uniforms: {
      tScene: { value: null }, tLight: { value: null }, tDepth: { value: null },
      uPixel: { value: new THREE.Vector2() }, uCamera: { value: new THREE.Vector3() },
      uExposure: { value: 1 }, uContrast: { value: 1 }, uSaturation: { value: 1 },
      uTint: { value: new THREE.Color() }, uShadowTint: { value: new THREE.Color() },
      uVignette: { value: 0 }, uBloom: { value: 0 }, uSharpness: { value: 0 },
      tHalo: { value: null }, tAmbient: { value: null }, uAmbientPixel: { value: new THREE.Vector2() },
      uShafts: { value: 0 }, uClouds: { value: 0 }, uOcclusion: { value: 1 },
      uSunlight: { value: new THREE.Color() }, uAirTint: { value: new THREE.Color() },
      uFocusDepth: { value: 20 }, uAir: { value: 0 },
    },
  });
  private readonly extract = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: extractLight, depthTest: false, depthWrite: false,
    uniforms: { tScene: this.grade.uniforms.tScene, uPixel: this.grade.uniforms.uPixel },
  });
  private readonly diffuse = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: diffuseLight, depthTest: false, depthWrite: false,
    uniforms: { tLight: this.grade.uniforms.tLight, uPixel: this.grade.uniforms.uPixel },
  });
  private readonly ambient = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: ambientPass, depthTest: false, depthWrite: false,
    uniforms: {
      tDepth: this.grade.uniforms.tDepth, uPixel: this.grade.uniforms.uPixel, uCamera: this.grade.uniforms.uCamera,
      tSun: { value: null }, tCloud: { value: null }, uRadius: { value: 1 },
      uViewToSun: { value: new THREE.Matrix4() }, uMapWidth: { value: 40 },
      uMapOrigin: { value: new THREE.Vector2() }, uCloudDrift: { value: new THREE.Vector2() },
      uShaftLength: { value: 0 },
    },
  });
  private quality?: GraphicsQuality;
  private bloomStrength = 0.14;
  private edgeResolve = false;
  private sharpness = 0;
  private directRender = false;
  private inPostPass = false;
  private fallbackListeners: Array<(reason: string) => void> = [];
  private readonly unsubResize: () => void;
  private readonly unsubContextRestored: () => void;
  private readonly unsubShaderError: () => void;

  constructor(private readonly core: EngineCore, quality: GraphicsQuality = core.getQuality()) {
    this.setQuality(quality);
    this.unsubResize = core.onResizeCallback(() => this.resize());
    this.unsubContextRestored = core.onContextRestored(() => {
      const q = this.quality ?? core.getQuality();
      this.quality = undefined;
      this.setQuality(q);
    });
    this.unsubShaderError = core.onShaderError((info) => {
      if (!this.inPostPass || this.directRender) return;
      this.activateDirectRender(`Post-processing shader error: ${info.summary}`);
    });
  }

  public onFallbackCallback(cb: (reason: string) => void): () => void {
    this.fallbackListeners.push(cb);
    return () => {
      this.fallbackListeners = this.fallbackListeners.filter((x) => x !== cb);
    };
  }

  public isDirectRenderFallback(): boolean {
    return this.directRender;
  }

  public setDirectRenderFallback(enabled: boolean): void {
    if (this.directRender === enabled) return;
    this.directRender = enabled;
    const { renderer } = this.core;
    renderer.toneMapping = enabled ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (enabled) {
      this.releaseTargets();
    } else {
      const q = this.quality ?? this.core.getQuality();
      this.quality = undefined;
      this.setQuality(q);
    }
  }

  private activateDirectRender(reason: string): void {
    if (this.directRender) return;
    console.warn(`[PostProcessingPipeline] Falling back to direct render: ${reason}`);
    this.directRender = true;
    this.core.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.releaseTargets();
    for (const cb of this.fallbackListeners) cb(reason);
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    if (this.directRender) return;
    const { renderer } = this.core;
    const profile = GRAPHICS_PROFILES[quality];
    const hasFloatBuf = renderer.extensions.has('EXT_color_buffer_float');
    const hasHalfBuf = renderer.extensions.has('EXT_color_buffer_half_float');
    const wantsHdr = profile.bloom && (hasFloatBuf || hasHalfBuf);
    let maxSamples = Math.min(renderer.capabilities.maxSamples, profile.samples);
    if (maxSamples > 0) {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.getInternalformatParameter === 'function') {
          const supported = (format: number): Int32Array =>
            gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? new Int32Array();
          const depth = supported(gl.DEPTH_COMPONENT24);
          // Avoid RGBA16F MSAA when only half-float is reported (some ANGLE drivers raise INVALID_ENUM).
          const colorFmt = wantsHdr && hasFloatBuf ? gl.RGBA16F : gl.RGBA8;
          const color = supported(colorFmt);
          maxSamples = color.find(n => n <= maxSamples && depth.includes(n)) ?? 0;
        }
      } catch {
        maxSamples = 0;
      }
    }
    const baseOcclusion =
      this.core.isMobile() && quality === 'medium' ? 0 : profile.occlusionSamples;
    const attempts: Array<{ hdr: boolean; samples: number; occlusion: number }> = [
      { hdr: wantsHdr, samples: wantsHdr && !hasFloatBuf ? 0 : maxSamples, occlusion: baseOcclusion },
    ];
    if (attempts[0].samples > 0) {
      attempts.push({ hdr: wantsHdr, samples: 0, occlusion: baseOcclusion });
    }
    if (wantsHdr) {
      attempts.push({ hdr: false, samples: 0, occlusion: baseOcclusion });
    }
    if (baseOcclusion > 0) {
      attempts.push({ hdr: false, samples: 0, occlusion: 0 });
    }

    const { width, height } = renderer.domElement;
    const w = Math.max(1, width);
    const h = Math.max(1, height);

    let chosen: { hdr: boolean; samples: number; occlusion: number } | null = null;
    let lastStatus = 0;
    for (const cfg of attempts) {
      this.releaseTargets();
      const type = cfg.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
      const depthTexture = cfg.occlusion
        ? new THREE.DepthTexture(w, h, THREE.UnsignedIntType) : null;
      this.sceneTarget = new THREE.WebGLRenderTarget(w, h, {
        type, samples: cfg.samples,
        depthTexture, resolveDepthBuffer: !!depthTexture,
      });
      this.sceneTarget.texture.userData.sceneLighting = true;
      this.lightTarget = cfg.hdr ? new THREE.WebGLRenderTarget(Math.ceil(w / 4), Math.ceil(h / 4), { type, depthBuffer: false }) : null;
      this.haloTarget = cfg.hdr ? new THREE.WebGLRenderTarget(Math.ceil(w / 8), Math.ceil(h / 8), { type, depthBuffer: false }) : null;
      const downsample = quality === 'medium' ? 3 : 2;
      this.ambientTarget = depthTexture ? new THREE.WebGLRenderTarget(Math.ceil(w / downsample), Math.ceil(h / downsample), {
        depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      }) : null;

      const targets = [this.sceneTarget, this.lightTarget, this.haloTarget, this.ambientTarget].filter(
        (t): t is THREE.WebGLRenderTarget => Boolean(t)
      );
      let ok = true;
      for (const t of targets) {
        const res = verifyRenderTargetComplete(renderer, t);
        if (!res.ok) {
          lastStatus = res.status;
          ok = false;
          break;
        }
      }
      if (ok) {
        chosen = cfg;
        break;
      }
    }

    if (!chosen) {
      this.activateDirectRender(`Incomplete framebuffer (status=0x${lastStatus.toString(16)})`);
      return;
    }

    renderer.toneMapping = THREE.NoToneMapping;
    this.ambient.defines = { AO_SAMPLES: chosen.occlusion, SHAFT_STEPS: chosen.occlusion ? profile.shaftSteps : 0 };
    this.ambient.needsUpdate = true;
    this.grade.defines = {
      ...this.ambient.defines,
      CONTACT_SAMPLES: chosen.occlusion ? profile.contactSamples : 0,
      ...(chosen.hdr ? { BLOOM: 1 } : {}),
    };
    this.setEdgeResolve(this.edgeResolve);
    this.grade.uniforms.uSharpness.value = chosen.samples > 0 ? this.sharpness : 0;
    this.grade.needsUpdate = true;
    this.grade.uniforms.tScene.value = this.sceneTarget.texture;
    this.grade.uniforms.tDepth.value = this.sceneTarget.depthTexture;
    this.grade.uniforms.tLight.value = this.lightTarget?.texture ?? null;
    this.grade.uniforms.tHalo.value = this.haloTarget?.texture ?? null;
    this.grade.uniforms.tAmbient.value = this.ambientTarget?.texture ?? null;
    this.resize();
  }

  public setEdgeResolve(requested: boolean): void {
    this.edgeResolve = requested;
    const enabled = requested && this.quality !== 'low';
    if (enabled === !!this.grade.defines.EDGE_RESOLVE) return;
    if (enabled) this.grade.defines.EDGE_RESOLVE = 1;
    else delete this.grade.defines.EDGE_RESOLVE;
    this.grade.needsUpdate = true;
  }

  public get samples(): number {
    return this.directRender ? 0 : this.sceneTarget?.samples ?? 0;
  }

  public setAtmosphere(
    settings: Required<SceneAtmosphere>, sun: THREE.DirectionalLight,
    cloudTile: THREE.Texture, airTint: THREE.Color, shaftLength: number
  ): void {
    this.sun = sun;
    this.shaftLength = shaftLength;
    this.bloomStrength = settings.bloomStrength;
    const u = this.grade.uniforms;
    u.uTint.value.set(settings.tint);
    u.uShadowTint.value.set(settings.shadowTint);
    u.uContrast.value = settings.contrast;
    u.uSaturation.value = settings.saturation;
    u.uVignette.value = settings.vignette;
    u.uClouds.value = settings.cloudShadows;
    u.uSunlight.value.copy(sun.color);
    u.uShafts.value = settings.lightShafts * Math.min(1.25, sun.intensity / 1.35);
    // Without MSAA (e.g. mobile medium quality), unsharp masking amplifies sub-pixel alpha-cutout
    // foliage shimmer; attenuate sharpening cleanly when samples === 0.
    this.sharpness = settings.sharpness;
    u.uSharpness.value = this.samples > 0 ? settings.sharpness : 0;
    u.uAir.value = settings.aerialPerspective;
    u.uAirTint.value.copy(airTint);
    u.uOcclusion.value = settings.ambientOcclusion;
    this.ambient.uniforms.uRadius.value = settings.occlusionRadius;
    this.ambient.uniforms.tCloud.value = cloudTile;
  }

  public setWindTime(t: number): void {
    this.ambient.uniforms.uCloudDrift.value.set(t * .0018, t * .00083);
  }

  private resize(): void {
    if (this.directRender || !this.sceneTarget) return;
    const { width, height } = this.core.renderer.domElement;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.sceneTarget.setSize(w, h);
    this.lightTarget?.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
    this.haloTarget?.setSize(Math.ceil(w / 8), Math.ceil(h / 8));
    if (this.ambientTarget) {
      const downsample = this.quality === 'medium' ? 3 : 2;
      this.ambientTarget.setSize(Math.ceil(w / downsample), Math.ceil(h / downsample));
      this.grade.uniforms.uAmbientPixel.value.set(1 / this.ambientTarget.width, 1 / this.ambientTarget.height);
    }
    this.grade.uniforms.uPixel.value.set(1 / w, 1 / h);
  }

  /** Submit full-screen shaders while the map is still being fetched. No
   * framebuffer clear or draw on the visible canvas is needed. */
  public primePasses(): void {
    const { renderer, camera } = this.core;
    if (this.directRender || !renderer.extensions.has('KHR_parallel_shader_compile')) return;
    const previous = renderer.getRenderTarget();
    const quad = new THREE.Mesh(new THREE.BufferGeometry(), this.grade);
    try {
      renderer.setRenderTarget(null);
      renderer.compile(quad, camera);
      if (this.ambientTarget) {
        renderer.setRenderTarget(this.ambientTarget);
        quad.material = this.ambient;
        renderer.compile(quad, camera);
      }
      if (this.lightTarget) {
        renderer.setRenderTarget(this.lightTarget);
        quad.material = this.extract;
        renderer.compile(quad, camera);
        quad.material = this.diffuse;
        renderer.compile(quad, camera);
      }
      renderer.getContext().flush();
    } catch {
      // Drivers without reliable parallel compilation can still compile
      // normally on first draw, with the usual shader diagnostics.
    } finally {
      renderer.setRenderTarget(previous);
      quad.geometry.dispose();
    }
  }

  /** Compile visible passes against the same offscreen format they will draw
   * into. This lets the driver link programs in parallel before the first draw. */
  public compileVisible(root: THREE.Object3D = this.core.scene, lighting = this.core.scene): void {
    const { renderer, camera } = this.core;
    const previous = renderer.getRenderTarget();
    // WebGLRenderer.compile normally visits hidden objects too. Feed it a
    // filtered traversal without detaching, cloning or mutating live nodes.
    const drawList = new THREE.Group();
    drawList.traverse = visit => visitShaderVariants(root, camera, visit);
    try {
      renderer.setRenderTarget(this.directRender ? null : this.sceneTarget);
      renderer.compile(drawList, camera, lighting);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  public render(): void {
    const { renderer, scene, camera } = this.core;
    if (this.directRender || !this.sceneTarget) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera);
    const u = this.grade.uniforms;
    u.uCamera.value.set(camera.near, camera.far, this.sceneTarget.height * camera.projectionMatrix.elements[5] * 0.5);
    this.inPostPass = true;
    try {
      if (this.ambientTarget) {
        const a = this.ambient.uniforms;
        const sun = this.sun;
        const shadow = sun?.castShadow && renderer.shadowMap.enabled ? sun.shadow : null;
        if (shadow?.map) {
          a.tSun.value = shadow.map.texture;
          a.uViewToSun.value.multiplyMatrices(shadow.matrix, camera.matrixWorld);
          a.uMapOrigin.value.set(shadow.matrix.elements[12], shadow.matrix.elements[13]);
          a.uMapWidth.value = shadow.camera.right - shadow.camera.left;
        }
        if (sun) {
          const axis = camera.matrixWorldInverse.elements;
          const p = sun.target.position;
          u.uFocusDepth.value = Math.max(1, -(axis[2] * p.x + axis[6] * p.y + axis[10] * p.z + axis[14]));
        }
        a.uShaftLength.value = shadow?.map && (u.uShafts.value || u.uClouds.value) ? this.shaftLength : 0;
        renderer.setRenderTarget(this.ambientTarget);
        this.quad.material = this.ambient;
        this.quad.render(renderer);
        if (this.directRender) return;
      }
      const strength = this.bloomStrength;
      if (this.lightTarget && this.haloTarget && strength > 0) {
        renderer.setRenderTarget(this.lightTarget);
        this.quad.material = this.extract;
        this.quad.render(renderer);
        if (this.directRender) return;
        renderer.setRenderTarget(this.haloTarget);
        this.quad.material = this.diffuse;
        this.quad.render(renderer);
        if (this.directRender) return;
      }
      u.uExposure.value = this.core.getExposure();
      u.uBloom.value = strength;
      renderer.setRenderTarget(null);
      this.quad.material = this.grade;
      this.quad.render(renderer);
    } finally {
      this.inPostPass = false;
      if (this.directRender) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      }
    }
  }

  private releaseTargets(): void {
    this.sceneTarget?.dispose();
    this.lightTarget?.dispose();
    this.haloTarget?.dispose();
    this.ambientTarget?.dispose();
    this.ambient.uniforms.tSun.value = null;
  }

  public dispose(): void {
    this.unsubResize();
    this.unsubContextRestored();
    this.unsubShaderError();
    this.releaseTargets();
    this.ambient.dispose();
    this.diffuse.dispose();
    this.extract.dispose();
    this.grade.dispose();
    this.quad.dispose();
  }
}
