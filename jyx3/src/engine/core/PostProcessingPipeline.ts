import * as THREE from 'three';
import type { EngineCore } from './EngineCore';
import type { FrameRateMode, GraphicsQuality, VisualStyle } from './types';

function createFullScreenTriangle(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return geo;
}

const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Half-Res Hardware-Depth SSAO (8-tap golden-angle spiral with IGN per-pixel jitter).
 * Reconstructs view-space normal via dFdx/dFdy with range-checked occlusion to eliminate silhouettes/halos.
 */
const SSAO_SHADER = {
  uniforms: {
    tDepth: { value: null as THREE.Texture | null },
    uInvProj: { value: new THREE.Matrix4() },
    uResolution: { value: new THREE.Vector2(640, 360) },
    uRadius: { value: 0.78 },
    uBias: { value: 0.042 },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDepth;
    uniform mat4 uInvProj;
    uniform vec2 uResolution;
    uniform float uRadius;
    uniform float uBias;
    varying vec2 vUv;

    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    vec3 getViewPos(vec2 uv) {
      float d = texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).r;
      if (d >= 0.99985) return vec3(0.0, 0.0, -9999.0);
      vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 vp = uInvProj * clip;
      return vp.xyz / max(1e-5, vp.w);
    }

    void main() {
      vec3 vp = getViewPos(vUv);
      if (vp.z < -4000.0) {
        gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
        return;
      }

      vec3 dx = dFdx(vp);
      vec3 dy = dFdy(vp);
      vec3 rawN = cross(dx, dy);
      float nLen = length(rawN);
      vec3 n = nLen > 1e-6 ? (rawN / nLen) : vec3(0.0, 0.0, 1.0);
      if (dot(n, normalize(-vp)) < 0.0) n = -n;

      float distScale = clamp(abs(vp.z) * 0.065, 0.65, 2.6);
      float rad = uRadius * mix(0.85, 1.35, clamp((abs(vp.z) - 5.0) * 0.05, 0.0, 1.0));
      vec2 screenRadius = clamp(vec2(rad / max(1.0, abs(vp.z))) * vec2(uResolution.y / max(1.0, uResolution.x), 1.0), vec2(0.004), vec2(0.055));

      float baseAngle = ign(gl_FragCoord.xy) * 6.2831853;
      float occ = 0.0;
      float validTaps = 0.0;

      for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float frac = (fi + 0.5) / 8.0;
        float ang = baseAngle + fi * 2.3999632; // Golden angle
        vec2 offset = vec2(cos(ang), sin(ang)) * (screenRadius * sqrt(frac));
        vec3 sp = getViewPos(vUv + offset);
        if (sp.z < -4000.0) continue;

        vec3 diff = sp - vp;
        float dLen = length(diff);
        if (dLen < 0.001) continue;
        float nd = dot(n, diff / dLen);
        float deltaZ = sp.z - vp.z; // Positive = closer to camera = occluding
        float rangeCheck = smoothstep(0.0, 1.0, rad / max(0.001, abs(deltaZ) + 0.01));
        if (nd > 0.06 && deltaZ > (uBias * distScale)) {
          occ += (nd - 0.06) * rangeCheck;
        }
        validTaps += 1.0;
      }

      float farFade = 1.0 - smoothstep(42.0, 95.0, abs(vp.z));
      float ao = validTaps > 0.5 ? 1.0 - clamp((occ / 8.0) * 1.45 * farFade, 0.0, 0.72) : 1.0;
      gl_FragColor = vec4(ao, ao, ao, 1.0);
    }
  `,
};

/**
 * Depth-aware 5-tap Bilateral Blur preserving architectural silhouettes & seams.
 */
const SSAO_BLUR_SHADER = {
  uniforms: {
    tAo: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tAo;
    uniform sampler2D tDepth;
    uniform vec2 uTexelSize;
    varying vec2 vUv;

    void main() {
      float centerD = texture2D(tDepth, vUv).r;
      float sum = texture2D(tAo, vUv).r * 2.0;
      float wSum = 2.0;

      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          if (x == 0 && y == 0) continue;
          vec2 uv = clamp(vUv + vec2(float(x), float(y)) * uTexelSize * 1.5, vec2(0.001), vec2(0.999));
          float sd = texture2D(tDepth, uv).r;
          float w = exp(-abs(sd - centerD) * 420.0);
          sum += texture2D(tAo, uv).r * w;
          wSum += w;
        }
      }
      float ao = clamp(sum / max(0.001, wSum), 0.44, 1.0);
      gl_FragColor = vec4(ao, ao, ao, 1.0);
    }
  `,
};

/**
 * Pass 0: Prefilter HDR highlights + Karis average downsample to eliminate bright pixel flickering.
 */
const BLOOM_PREFILTER_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uThreshold: { value: 0.96 },
    uKnee: { value: 0.48 },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexelSize;
    uniform float uThreshold;
    uniform float uKnee;
    varying vec2 vUv;

    float luma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    vec3 softThreshold(vec3 col) {
      float br = max(col.r, max(col.g, col.b));
      float rq = clamp(br - (uThreshold - uKnee), 0.0, uKnee * 2.0);
      rq = (rq * rq) / max(0.0001, 4.0 * uKnee);
      float w = max(rq, br - uThreshold) / max(br, 0.0001);
      return max(vec3(0.0), col * w);
    }

    vec3 karisSample(vec2 uv) {
      vec3 c = softThreshold(max(vec3(0.0), texture2D(tDiffuse, uv).rgb));
      float k = 1.0 / (1.0 + luma(c));
      return c * k;
    }

    void main() {
      vec2 o = uTexelSize;
      vec3 c0 = karisSample(vUv + vec2(-o.x, -o.y));
      vec3 c1 = karisSample(vUv + vec2( o.x, -o.y));
      vec3 c2 = karisSample(vUv + vec2(-o.x,  o.y));
      vec3 c3 = karisSample(vUv + vec2( o.x,  o.y));
      vec3 c4 = karisSample(vUv);
      vec3 sum = (c0 + c1 + c2 + c3) * 0.15 + c4 * 0.40;
      gl_FragColor = vec4(clamp(sum * 1.18, vec3(0.0), vec3(8.0)), 1.0);
    }
  `,
};

/**
 * Dual-Kawase 5-tap downsample filter.
 */
const KAWASE_DOWN_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexelSize;
    varying vec2 vUv;
    void main() {
      vec2 halfPx = uTexelSize * 0.5;
      vec3 sum = texture2D(tDiffuse, vUv).rgb * 4.0;
      sum += texture2D(tDiffuse, vUv - halfPx).rgb;
      sum += texture2D(tDiffuse, vUv + halfPx).rgb;
      sum += texture2D(tDiffuse, vUv + vec2(halfPx.x, -halfPx.y)).rgb;
      sum += texture2D(tDiffuse, vUv - vec2(halfPx.x, -halfPx.y)).rgb;
      gl_FragColor = vec4(sum / 8.0, 1.0);
    }
  `,
};

/**
 * Dual-Kawase 9-tap tent upsample + blend with finer mip level.
 */
const KAWASE_UP_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tPrev: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    uScatter: { value: 0.72 },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tPrev;
    uniform vec2 uTexelSize;
    uniform float uScatter;
    varying vec2 vUv;
    void main() {
      vec2 h = uTexelSize * 1.25;
      vec3 up = texture2D(tDiffuse, vUv + vec2(-h.x, -h.y)).rgb * 1.0;
      up += texture2D(tDiffuse, vUv + vec2(0.0,  -h.y)).rgb * 2.0;
      up += texture2D(tDiffuse, vUv + vec2( h.x, -h.y)).rgb * 1.0;
      up += texture2D(tDiffuse, vUv + vec2(-h.x,  0.0)).rgb * 2.0;
      up += texture2D(tDiffuse, vUv).rgb * 4.0;
      up += texture2D(tDiffuse, vUv + vec2( h.x,  0.0)).rgb * 2.0;
      up += texture2D(tDiffuse, vUv + vec2(-h.x,  h.y)).rgb * 1.0;
      up += texture2D(tDiffuse, vUv + vec2(0.0,   h.y)).rgb * 2.0;
      up += texture2D(tDiffuse, vUv + vec2( h.x,  h.y)).rgb * 1.0;
      up /= 16.0;
      vec3 base = texture2D(tPrev, vUv).rgb;
      gl_FragColor = vec4(mix(base, base + up, uScatter), 1.0);
    }
  `,
};

/**
 * Copies opaque color + hardware depth from opaqueRT into sceneRT so water meshes
 * can sample opaqueRT.depthTexture and opaqueRT.texture with zero WebGL feedback loop.
 */
const COPY_COLOR_DEPTH_SHADER = {
  uniforms: {
    tColor: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tColor;
    uniform sampler2D tDepth;
    varying vec2 vUv;
    void main() {
      gl_FragColor = texture2D(tColor, vUv);
      gl_FragDepth = texture2D(tDepth, vUv).r;
    }
  `,
};

/**
 * Single-pass Unified Uber Final Shader:
 * Radial shockwave refraction + chromatic pulse + FXAA 3.11 + Indigo-Tinted SSAO +
 * Screen-Space Guofeng Height Mist & Mie Sun Scatter + Dual-Kawase bloom +
 * Guofeng color grading + AgX/ACES tone mapping + vignette + linear-to-sRGB output.
 */
const UBER_FINAL_SHADER = {
  uniforms: {
    tScene: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tAo: { value: null as THREE.Texture | null },
    tBloom: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uInvViewProj: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uHasAo: { value: 0.0 },
    uAoStrength: { value: 0.9 },
    uMistColor: { value: new THREE.Color('#9ec0db') },
    uSunScatterColor: { value: new THREE.Color('#ffdca4') },
    uSunDir: { value: new THREE.Vector3(0.45, 0.5, 0.45).normalize() },
    uMistDensity: { value: 0.0 },
    uMistStart: { value: 18.0 },
    uMistHeightFalloff: { value: 0.09 },
    uMistBaseY: { value: 0.0 },
    uBloomStrength: { value: 0.28 },
    uHasBloom: { value: 1.0 },
    uExposure: { value: 1.0 },
    uTint: { value: new THREE.Color(1.0, 0.996, 0.988) },
    uShadowTint: { value: new THREE.Color(0.9, 0.94, 1.0) },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.1 },
    uVignette: { value: 0.08 },
    uToneMode: { value: 1.0 },
    uFxaaEnabled: { value: 1.0 },
    uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uShockRadius: { value: 0.0 },
    uShockStrength: { value: 0.0 },
    uChromaStrength: { value: 0.0 },
  },
  vertexShader: FULLSCREEN_VERTEX,
  fragmentShader: /* glsl */ `
    uniform sampler2D tScene;
    uniform sampler2D tDepth;
    uniform sampler2D tAo;
    uniform sampler2D tBloom;
    uniform vec2 uTexelSize;
    uniform mat4 uInvViewProj;
    uniform vec3 uCamPos;
    uniform float uHasAo;
    uniform float uAoStrength;
    uniform vec3 uMistColor;
    uniform vec3 uSunScatterColor;
    uniform vec3 uSunDir;
    uniform float uMistDensity;
    uniform float uMistStart;
    uniform float uMistHeightFalloff;
    uniform float uMistBaseY;
    uniform float uBloomStrength;
    uniform float uHasBloom;
    uniform float uExposure;
    uniform vec3 uTint;
    uniform vec3 uShadowTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uToneMode;
    uniform float uFxaaEnabled;
    uniform vec2 uShockCenter;
    uniform float uShockRadius;
    uniform float uShockStrength;
    uniform float uChromaStrength;
    varying vec2 vUv;

    float rgbLuma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    vec3 sampleSceneFxaa(vec2 uv) {
      vec3 rgbM = texture2D(tScene, uv).rgb;
      if (uFxaaEnabled < 0.5) return rgbM;

      vec3 rgbNW = texture2D(tScene, uv + vec2(-uTexelSize.x, -uTexelSize.y)).rgb;
      vec3 rgbNE = texture2D(tScene, uv + vec2( uTexelSize.x, -uTexelSize.y)).rgb;
      vec3 rgbSW = texture2D(tScene, uv + vec2(-uTexelSize.x,  uTexelSize.y)).rgb;
      vec3 rgbSE = texture2D(tScene, uv + vec2( uTexelSize.x,  uTexelSize.y)).rgb;

      float lumaNW = rgbLuma(rgbNW);
      float lumaNE = rgbLuma(rgbNE);
      float lumaSW = rgbLuma(rgbSW);
      float lumaSE = rgbLuma(rgbSE);
      float lumaM  = rgbLuma(rgbM);

      float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
      float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
      float lumaRange = lumaMax - lumaMin;
      if (lumaRange < max(0.0312, lumaMax * 0.125)) return rgbM;

      vec2 dir;
      dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
      dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));
      float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 1.0 / 128.0);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-6.0), vec2(6.0)) * uTexelSize;

      vec3 rgbA = 0.5 * (
        texture2D(tScene, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
        texture2D(tScene, uv + dir * (2.0 / 3.0 - 0.5)).rgb
      );
      vec3 rgbB = rgbA * 0.5 + 0.25 * (
        texture2D(tScene, uv + dir * -0.5).rgb +
        texture2D(tScene, uv + dir *  0.5).rgb
      );
      float lumaB = rgbLuma(rgbB);
      if (lumaB < lumaMin || lumaB > lumaMax) return rgbA;
      return rgbB;
    }

    vec3 agxDefaultContrastApprox(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return + 15.5     * x4 * x2
             - 40.14    * x4 * x
             + 31.96    * x4
             - 6.868    * x2 * x
             + 0.4298   * x2
             + 0.1191   * x
             - 0.00232;
    }

    vec3 applyAgX(vec3 val) {
      const mat3 agxMat = mat3(
        0.842479062253094, 0.0423282422610123, 0.0423756549057051,
        0.0784335999999992, 0.878468636469772, 0.0784336,
        0.0792237451477643, 0.0791661274605434, 0.879142973793104
      );
      const mat3 agxInvMat = mat3(
        1.19687900512017, -0.0528968517574562, -0.0529716355144438,
        -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
        -0.0990297440797205, -0.0989611768448433, 1.15107367264116
      );
      val = agxMat * max(vec3(1e-6), val);
      val = clamp(log2(val), -12.47393, 4.026069);
      val = (val - (-12.47393)) / (4.026069 - (-12.47393));
      val = agxDefaultContrastApprox(val);
      val = agxInvMat * val;
      return clamp(val, vec3(0.0), vec3(1.0));
    }

    void main() {
      vec2 uv = vUv;

      // 1. Optional combat radial shockwave refraction
      if (uShockStrength > 0.0005) {
        vec2 delta = uv - uShockCenter;
        float aspect = uTexelSize.y / max(1e-6, uTexelSize.x);
        vec2 metric = vec2(delta.x * aspect, delta.y);
        float dist = length(metric);
        float ring = exp(-pow((dist - uShockRadius) / 0.065, 2.0));
        vec2 dir = dist > 0.0001 ? normalize(delta) : vec2(0.0);
        uv = clamp(uv - dir * (ring * uShockStrength), vec2(0.001), vec2(0.999));
      }

      // 2. FXAA + optional impact chromatic aberration
      vec3 col = max(vec3(0.0), sampleSceneFxaa(uv));
      if (uChromaStrength > 0.0004) {
        vec2 dir = (uv - 0.5) * uChromaStrength;
        col.r = max(0.0, texture2D(tScene, clamp(uv + dir, 0.001, 0.999)).r);
        col.b = max(0.0, texture2D(tScene, clamp(uv - dir, 0.001, 0.999)).b);
      }

      // 3. Cool indigo-tinted Half-Res SSAO (grounds walls, props & characters like Tianming 2 / Yanyun)
      if (uHasAo > 0.5 && uAoStrength > 0.01) {
        float ao = mix(1.0, texture2D(tAo, uv).r, uAoStrength);
        col *= mix(vec3(0.56, 0.61, 0.74), vec3(1.0), ao);
      }

      // 4. Screen-space Guofeng Height Mist + Sun Mie Forward Scatter
      if (uMistDensity > 0.0001) {
        float rawD = texture2D(tDepth, uv).r;
        if (rawD < 0.99985) {
          vec4 clip = vec4(uv * 2.0 - 1.0, rawD * 2.0 - 1.0, 1.0);
          vec4 wp4 = uInvViewProj * clip;
          vec3 wp = wp4.xyz / max(1e-5, wp4.w);
          vec3 vDir = normalize(wp - uCamPos);
          float dist = length(wp - uCamPos);
          float hDecay = exp(-max(0.0, wp.y - uMistBaseY) * uMistHeightFalloff);
          float dFog = 1.0 - exp(-max(0.0, dist - uMistStart) * uMistDensity);
          float mistFactor = clamp(dFog * mix(0.28, 1.0, hDecay), 0.0, 0.68);
          float sunAlign = pow(max(0.0, dot(vDir, uSunDir)), 6.0);
          vec3 mistCol = mix(uMistColor, uSunScatterColor, sunAlign * 0.65);
          col = mix(col, mistCol, mistFactor);
        }
      }

      // 5. Dual-Kawase HDR Bloom blend
      if (uHasBloom > 0.5 && uBloomStrength > 0.001) {
        vec3 bloom = max(vec3(0.0), texture2D(tBloom, uv).rgb);
        col += bloom * uBloomStrength;
      }

      col *= uExposure;

      // 6. Stylized Guofeng Color Grading
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(vec3(0.0), mix(vec3(luma), col, uSaturation));
      float hiFactor = clamp(luma / (luma + 0.42), 0.0, 1.0);
      col *= mix(uShadowTint, uTint, hiFactor);
      col = max(vec3(0.0), (col - 0.217) * uContrast + 0.217);

      // 7. Tone mapping: AgX Filmic in nextgen_aa, gentle shoulder in classic
      if (uToneMode > 0.5) {
        vec3 agxCol = applyAgX(col * 1.06);
        col = pow(clamp(agxCol, vec3(0.0), vec3(1.0)), vec3(2.2));
      } else {
        vec3 excess = max(vec3(0.0), col - vec3(0.92));
        col = col - excess + excess / (1.0 + excess * 0.85);
      }

      // 8. Smooth vignette
      vec2 centered = vUv - 0.5;
      float vig = clamp(1.0 - dot(centered, centered) * uVignette * 1.45, 0.68, 1.0);
      col *= vig;

      gl_FragColor = linearToOutputTexel(vec4(max(vec3(0.0), col), 1.0));
    }
  `,
};

export interface WaterPassHooks {
  onBeforeOpaque?: () => void;
  onBindWaterDepth?: (depthTex: THREE.Texture | null, colorTex: THREE.Texture | null, width: number, height: number) => void;
  onAfterOpaqueBeforeWater?: () => void;
  onAfterWater?: () => void;
  hasWater: () => boolean;
}

/**
 * Zero-allocation Single-Pass Dual-Kawase + Half-Res Depth SSAO + Height Mist + AgX Filmic + FXAA + Shockwave Post-Processing Pipeline.
 */
export class PostProcessingPipeline {
  private core: EngineCore;
  private quality: GraphicsQuality;
  private visualStyle: VisualStyle;
  private frameRateMode: FrameRateMode;

  private quadGeo = createFullScreenTriangle();
  private orthoScene = new THREE.Scene();
  private orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private fsQuad: THREE.Mesh;

  private sceneRT: THREE.WebGLRenderTarget;
  private opaqueRT: THREE.WebGLRenderTarget;
  private ssaoRT: THREE.WebGLRenderTarget | null = null;
  private ssaoBlurRT: THREE.WebGLRenderTarget | null = null;
  private bloomDownRTs: THREE.WebGLRenderTarget[] = [];
  private bloomUpRTs: THREE.WebGLRenderTarget[] = [];

  private ssaoMat: THREE.ShaderMaterial;
  private ssaoBlurMat: THREE.ShaderMaterial;
  private prefilterMat: THREE.ShaderMaterial;
  private downMat: THREE.ShaderMaterial;
  private upMat: THREE.ShaderMaterial;
  private copyDepthMat: THREE.ShaderMaterial;
  private finalMat: THREE.ShaderMaterial;

  private customBloomStrength: number | null = null;
  private defaultBloomStrength = 0.28;
  private customToneMode: VisualStyle | null = null;
  private mistConfiguredDensity = 0.0;

  private shockAge = 0;
  private shockDur = 0;
  private shockBaseStrength = 0;
  private chromaAge = 0;
  private chromaDur = 0;
  private chromaBaseStrength = 0;

  private pixelWidth = 1280;
  private pixelHeight = 720;
  private lastSceneDrawCalls = 0;
  private lastSceneTriangles = 0;
  private readonly tmpInvViewProj = new THREE.Matrix4();

  private unsubResize: () => void;
  private unsubExposure: () => void;

  constructor(core: EngineCore, quality: GraphicsQuality = 'extreme') {
    this.core = core;
    this.quality = quality;
    this.visualStyle = core.getVisualStyle();
    this.frameRateMode = core.getFrameRateMode();

    const w = Math.max(1, core.container.clientWidth);
    const h = Math.max(1, core.container.clientHeight);
    const dpr = core.renderer.getPixelRatio();
    this.pixelWidth = Math.max(2, Math.round(w * dpr));
    this.pixelHeight = Math.max(2, Math.round(h * dpr));

    this.sceneRT = this.createMainRT(this.pixelWidth, this.pixelHeight, true);
    this.opaqueRT = this.createMainRT(this.pixelWidth, this.pixelHeight, true);

    this.ssaoMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SSAO_SHADER.uniforms),
      vertexShader: SSAO_SHADER.vertexShader,
      fragmentShader: SSAO_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.ssaoBlurMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SSAO_BLUR_SHADER.uniforms),
      vertexShader: SSAO_BLUR_SHADER.vertexShader,
      fragmentShader: SSAO_BLUR_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.prefilterMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(BLOOM_PREFILTER_SHADER.uniforms),
      vertexShader: BLOOM_PREFILTER_SHADER.vertexShader,
      fragmentShader: BLOOM_PREFILTER_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.downMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(KAWASE_DOWN_SHADER.uniforms),
      vertexShader: KAWASE_DOWN_SHADER.vertexShader,
      fragmentShader: KAWASE_DOWN_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.upMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(KAWASE_UP_SHADER.uniforms),
      vertexShader: KAWASE_UP_SHADER.vertexShader,
      fragmentShader: KAWASE_UP_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.copyDepthMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(COPY_COLOR_DEPTH_SHADER.uniforms),
      vertexShader: COPY_COLOR_DEPTH_SHADER.vertexShader,
      fragmentShader: COPY_COLOR_DEPTH_SHADER.fragmentShader,
      depthTest: true,
      depthWrite: true,
      depthFunc: THREE.AlwaysDepth,
    });
    this.finalMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(UBER_FINAL_SHADER.uniforms),
      vertexShader: UBER_FINAL_SHADER.vertexShader,
      fragmentShader: UBER_FINAL_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.finalMat.uniforms.uExposure.value = core.getExposure();

    this.fsQuad = new THREE.Mesh(this.quadGeo, this.finalMat);
    this.fsQuad.frustumCulled = false;
    this.orthoScene.add(this.fsQuad);

    this.rebuildSsaoTargets();
    this.rebuildBloomTargets();
    this.syncPipelineModeUniforms();

    this.unsubResize = core.onResizeCallback((nw, nh) => this.resize(nw, nh));
    this.unsubExposure = core.onExposureCallback((exp) => {
      this.finalMat.uniforms.uExposure.value = exp;
    });
  }

  private createMainRT(pw: number, ph: number, withDepthTex: boolean): THREE.WebGLRenderTarget {
    const depthTexture = withDepthTex ? new THREE.DepthTexture(pw, ph) : null;
    if (depthTexture) {
      depthTexture.type = THREE.UnsignedIntType;
      depthTexture.minFilter = THREE.NearestFilter;
      depthTexture.magFilter = THREE.NearestFilter;
    }
    return new THREE.WebGLRenderTarget(pw, ph, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture,
    });
  }

  private shouldUseSsao(): boolean {
    return (
      this.visualStyle === 'nextgen_aa' &&
      this.quality !== 'low' &&
      this.frameRateMode !== 'high_refresh'
    );
  }

  private rebuildSsaoTargets(): void {
    this.ssaoRT?.dispose();
    this.ssaoBlurRT?.dispose();
    this.ssaoRT = null;
    this.ssaoBlurRT = null;

    if (!this.shouldUseSsao()) return;

    const hw = Math.max(2, Math.floor(this.pixelWidth / 2));
    const hh = Math.max(2, Math.floor(this.pixelHeight / 2));
    this.ssaoRT = new THREE.WebGLRenderTarget(hw, hh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.ssaoBlurRT = new THREE.WebGLRenderTarget(hw, hh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.ssaoMat.uniforms.uResolution.value.set(hw, hh);
    this.ssaoBlurMat.uniforms.uTexelSize.value.set(1 / hw, 1 / hh);
  }

  private getBloomLevels(): number {
    if (this.quality === 'low') return 0;
    if (this.frameRateMode === 'high_refresh' || this.quality === 'medium') return 3;
    return 4;
  }

  private rebuildBloomTargets(): void {
    for (const rt of this.bloomDownRTs) rt.dispose();
    for (const rt of this.bloomUpRTs) rt.dispose();
    this.bloomDownRTs = [];
    this.bloomUpRTs = [];

    const levels = this.getBloomLevels();
    if (levels === 0) return;

    let bw = Math.max(2, Math.floor(this.pixelWidth / 2));
    let bh = Math.max(2, Math.floor(this.pixelHeight / 2));
    for (let i = 0; i < levels; i++) {
      const down = new THREE.WebGLRenderTarget(bw, bh, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
      });
      this.bloomDownRTs.push(down);
      if (i < levels - 1) {
        const up = new THREE.WebGLRenderTarget(bw, bh, {
          type: THREE.HalfFloatType,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          depthBuffer: false,
        });
        this.bloomUpRTs.push(up);
      }
      bw = Math.max(2, Math.floor(bw / 2));
      bh = Math.max(2, Math.floor(bh / 2));
    }
  }

  private syncPipelineModeUniforms(): void {
    const style = this.customToneMode ?? this.visualStyle;
    const isNextGen = style === 'nextgen_aa';
    this.finalMat.uniforms.uToneMode.value = isNextGen ? 1.0 : 0.0;
    this.finalMat.uniforms.uFxaaEnabled.value = this.quality === 'low' ? 0.0 : 1.0;
    this.finalMat.uniforms.uMistDensity.value = isNextGen ? this.mistConfiguredDensity : 0.0;
    this.finalMat.uniforms.uHasAo.value =
      isNextGen && this.shouldUseSsao() && this.ssaoBlurRT ? 1.0 : 0.0;

    if (isNextGen) {
      this.prefilterMat.uniforms.uThreshold.value = 0.94;
      this.prefilterMat.uniforms.uKnee.value = 0.48;
      this.upMat.uniforms.uScatter.value = 0.74;
    } else {
      this.prefilterMat.uniforms.uThreshold.value = 1.25;
      this.prefilterMat.uniforms.uKnee.value = 0.3;
      this.upMat.uniforms.uScatter.value = 0.55;
    }

    const strength =
      this.quality === 'low'
        ? 0.0
        : this.customBloomStrength ?? this.defaultBloomStrength;
    this.finalMat.uniforms.uBloomStrength.value = strength;
    this.finalMat.uniforms.uHasBloom.value =
      this.quality !== 'low' && strength > 0.005 && this.bloomDownRTs.length > 0 ? 1.0 : 0.0;
  }

  public setVisualStyle(style: VisualStyle): void {
    this.visualStyle = style;
    this.rebuildSsaoTargets();
    this.syncPipelineModeUniforms();
  }

  public setFrameRateMode(mode: FrameRateMode): void {
    this.frameRateMode = mode;
    this.rebuildSsaoTargets();
    this.rebuildBloomTargets();
    this.syncPipelineModeUniforms();
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const w = Math.max(1, this.core.container.clientWidth);
    const h = Math.max(1, this.core.container.clientHeight);
    this.resize(w, h);
  }

  public setDefaultBloomStrength(strength: number): void {
    this.defaultBloomStrength = Math.max(0, Math.min(0.8, strength));
    this.syncPipelineModeUniforms();
  }

  public setBloomStrength(strength: number | undefined): void {
    this.customBloomStrength = strength === undefined ? null : Math.max(0, Math.min(1.5, strength));
    this.syncPipelineModeUniforms();
  }

  public setColorGrade(opts: {
    tint?: string;
    shadowTint?: string;
    contrast?: number;
    saturation?: number;
    vignette?: number;
  }): void {
    if (opts.tint) this.finalMat.uniforms.uTint.value.set(opts.tint);
    if (opts.shadowTint) this.finalMat.uniforms.uShadowTint.value.set(opts.shadowTint);
    if (opts.contrast !== undefined) this.finalMat.uniforms.uContrast.value = opts.contrast;
    if (opts.saturation !== undefined) this.finalMat.uniforms.uSaturation.value = opts.saturation;
    if (opts.vignette !== undefined) this.finalMat.uniforms.uVignette.value = opts.vignette;
  }

  public setAtmospherePost(opts: {
    mistColor?: string;
    mistDensity?: number;
    mistStart?: number;
    mistHeightFalloff?: number;
    mistBaseY?: number;
    sunDir?: THREE.Vector3;
    sunScatterColor?: string;
    aoStrength?: number;
  }): void {
    if (opts.mistColor) this.finalMat.uniforms.uMistColor.value.set(opts.mistColor);
    if (opts.mistDensity !== undefined) this.mistConfiguredDensity = opts.mistDensity;
    if (opts.mistStart !== undefined) this.finalMat.uniforms.uMistStart.value = opts.mistStart;
    if (opts.mistHeightFalloff !== undefined) {
      this.finalMat.uniforms.uMistHeightFalloff.value = opts.mistHeightFalloff;
    }
    if (opts.mistBaseY !== undefined) this.finalMat.uniforms.uMistBaseY.value = opts.mistBaseY;
    if (opts.sunDir) this.finalMat.uniforms.uSunDir.value.copy(opts.sunDir).normalize();
    if (opts.sunScatterColor) {
      this.finalMat.uniforms.uSunScatterColor.value.set(opts.sunScatterColor);
    }
    if (opts.aoStrength !== undefined) this.finalMat.uniforms.uAoStrength.value = opts.aoStrength;
    this.syncPipelineModeUniforms();
  }

  /**
   * Triggers a brief screen-space shockwave distortion (used on heavy martial arts hits).
   */
  public triggerShockwave(ndcX = 0, ndcY = 0, strength = 0.024, duration = 0.34): void {
    if (this.quality === 'low' || this.visualStyle !== 'nextgen_aa') return;
    this.finalMat.uniforms.uShockCenter.value.set(ndcX * 0.5 + 0.5, ndcY * 0.5 + 0.5);
    this.shockAge = 0;
    this.shockDur = Math.max(0.1, duration);
    this.shockBaseStrength = THREE.MathUtils.clamp(strength, 0.004, 0.045);
  }

  /**
   * Triggers a brief combat impact chromatic aberration pulse.
   */
  public triggerChromaticPulse(strength = 0.0042, duration = 0.2): void {
    if (this.quality === 'low' || this.visualStyle !== 'nextgen_aa') return;
    this.chromaAge = 0;
    this.chromaDur = Math.max(0.06, duration);
    this.chromaBaseStrength = THREE.MathUtils.clamp(strength, 0.001, 0.012);
  }

  public update(dt: number): void {
    if (this.shockDur > 0) {
      this.shockAge += dt;
      const t = this.shockAge / this.shockDur;
      if (t >= 1) {
        this.shockDur = 0;
        this.finalMat.uniforms.uShockStrength.value = 0;
      } else {
        this.finalMat.uniforms.uShockRadius.value = 0.04 + t * 0.62;
        this.finalMat.uniforms.uShockStrength.value = this.shockBaseStrength * (1 - t) * (1 - t);
      }
    }
    if (this.chromaDur > 0) {
      this.chromaAge += dt;
      const t = this.chromaAge / this.chromaDur;
      if (t >= 1) {
        this.chromaDur = 0;
        this.finalMat.uniforms.uChromaStrength.value = 0;
      } else {
        this.finalMat.uniforms.uChromaStrength.value = this.chromaBaseStrength * (1 - t);
      }
    }
  }

  public resize(w: number, h: number): void {
    const dpr = this.core.renderer.getPixelRatio();
    const pw = Math.max(2, Math.round(w * dpr));
    const ph = Math.max(2, Math.round(h * dpr));
    if (
      pw === this.pixelWidth &&
      ph === this.pixelHeight &&
      this.bloomDownRTs.length === this.getBloomLevels()
    ) {
      return;
    }
    this.pixelWidth = pw;
    this.pixelHeight = ph;

    this.sceneRT.dispose();
    this.opaqueRT.dispose();
    this.sceneRT = this.createMainRT(pw, ph, true);
    this.opaqueRT = this.createMainRT(pw, ph, true);

    this.finalMat.uniforms.uTexelSize.value.set(1 / pw, 1 / ph);
    this.rebuildSsaoTargets();
    this.rebuildBloomTargets();
    this.syncPipelineModeUniforms();
  }

  public getLastRenderStats(): { drawCalls: number; triangles: number } {
    return {
      drawCalls: this.lastSceneDrawCalls,
      triangles: this.lastSceneTriangles,
    };
  }

  public render(waterHooks?: WaterPassHooks): void {
    const renderer = this.core.renderer;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;

    if (this.quality === 'low') {
      waterHooks?.onBindWaterDepth?.(null, null, this.pixelWidth, this.pixelHeight);
      renderer.setRenderTarget(null);
      renderer.render(this.core.scene, this.core.camera);
      this.lastSceneDrawCalls = renderer.info.render.calls;
      this.lastSceneTriangles = renderer.info.render.triangles;
      return;
    }

    const useDepthWaterPass =
      Boolean(waterHooks?.hasWater()) && this.visualStyle === 'nextgen_aa';

    if (useDepthWaterPass && waterHooks) {
      // 1. Render non-water scene into opaqueRT (captures hardware depth + color)
      waterHooks.onBeforeOpaque?.();
      renderer.setRenderTarget(this.opaqueRT);
      renderer.clear(true, true, false);
      renderer.render(this.core.scene, this.core.camera);
      let dc = renderer.info.render.calls;
      let tri = renderer.info.render.triangles;

      // 2. Copy opaqueRT color + depth into sceneRT (zero feedback loop)
      renderer.setRenderTarget(this.sceneRT);
      renderer.autoClear = false;
      this.copyDepthMat.uniforms.tColor.value = this.opaqueRT.texture;
      this.copyDepthMat.uniforms.tDepth.value = this.opaqueRT.depthTexture;
      this.fsQuad.material = this.copyDepthMat;
      renderer.render(this.orthoScene, this.orthoCam);

      // 3. Render ONLY water pass onto sceneRT reading opaqueRT depth & color
      waterHooks.onBindWaterDepth?.(
        this.opaqueRT.depthTexture,
        this.opaqueRT.texture,
        this.pixelWidth,
        this.pixelHeight
      );
      waterHooks.onAfterOpaqueBeforeWater?.();
      const prevBg = this.core.scene.background;
      this.core.scene.background = null;
      try {
        renderer.render(this.core.scene, this.core.camera);
        dc += renderer.info.render.calls;
        tri += renderer.info.render.triangles;
      } finally {
        this.core.scene.background = prevBg;
        waterHooks.onAfterWater?.();
        renderer.autoClear = prevAutoClear;
      }
      this.lastSceneDrawCalls = dc;
      this.lastSceneTriangles = tri;
    } else {
      waterHooks?.onBindWaterDepth?.(null, null, this.pixelWidth, this.pixelHeight);
      renderer.setRenderTarget(this.sceneRT);
      renderer.render(this.core.scene, this.core.camera);
      this.lastSceneDrawCalls = renderer.info.render.calls;
      this.lastSceneTriangles = renderer.info.render.triangles;
    }

    // Half-Res Depth SSAO + Bilateral Blur (runs after sceneRT is unbound)
    const activeDepthTex = useDepthWaterPass
      ? this.opaqueRT.depthTexture
      : this.sceneRT.depthTexture;
    let finalAoTex: THREE.Texture | null = null;
    if (this.shouldUseSsao() && this.ssaoRT && this.ssaoBlurRT && activeDepthTex) {
      this.ssaoMat.uniforms.tDepth.value = activeDepthTex;
      this.ssaoMat.uniforms.uInvProj.value.copy(this.core.camera.projectionMatrixInverse);
      this.fsQuad.material = this.ssaoMat;
      renderer.setRenderTarget(this.ssaoRT);
      renderer.render(this.orthoScene, this.orthoCam);

      this.ssaoBlurMat.uniforms.tAo.value = this.ssaoRT.texture;
      this.ssaoBlurMat.uniforms.tDepth.value = activeDepthTex;
      this.fsQuad.material = this.ssaoBlurMat;
      renderer.setRenderTarget(this.ssaoBlurRT);
      renderer.render(this.orthoScene, this.orthoCam);
      finalAoTex = this.ssaoBlurRT.texture;
    }

    // Dual-Kawase Bloom pyramid
    let finalBloomTex: THREE.Texture | null = null;
    const strength = this.customBloomStrength ?? this.defaultBloomStrength;
    if (strength > 0.005 && this.bloomDownRTs.length > 0) {
      this.prefilterMat.uniforms.tDiffuse.value = this.sceneRT.texture;
      this.prefilterMat.uniforms.uTexelSize.value.set(1 / this.pixelWidth, 1 / this.pixelHeight);
      this.fsQuad.material = this.prefilterMat;
      renderer.setRenderTarget(this.bloomDownRTs[0]);
      renderer.render(this.orthoScene, this.orthoCam);

      for (let i = 1; i < this.bloomDownRTs.length; i++) {
        const src = this.bloomDownRTs[i - 1];
        const dst = this.bloomDownRTs[i];
        this.downMat.uniforms.tDiffuse.value = src.texture;
        this.downMat.uniforms.uTexelSize.value.set(1 / src.width, 1 / src.height);
        this.fsQuad.material = this.downMat;
        renderer.setRenderTarget(dst);
        renderer.render(this.orthoScene, this.orthoCam);
      }

      if (this.bloomUpRTs.length > 0) {
        let curTex = this.bloomDownRTs[this.bloomDownRTs.length - 1].texture;
        let curW = this.bloomDownRTs[this.bloomDownRTs.length - 1].width;
        let curH = this.bloomDownRTs[this.bloomDownRTs.length - 1].height;
        for (let i = this.bloomUpRTs.length - 1; i >= 0; i--) {
          const prevDown = this.bloomDownRTs[i];
          const upDst = this.bloomUpRTs[i];
          this.upMat.uniforms.tDiffuse.value = curTex;
          this.upMat.uniforms.tPrev.value = prevDown.texture;
          this.upMat.uniforms.uTexelSize.value.set(1 / curW, 1 / curH);
          this.fsQuad.material = this.upMat;
          renderer.setRenderTarget(upDst);
          renderer.render(this.orthoScene, this.orthoCam);
          curTex = upDst.texture;
          curW = upDst.width;
          curH = upDst.height;
        }
        finalBloomTex = curTex;
      } else {
        finalBloomTex = this.bloomDownRTs[0].texture;
      }
    }

    // Unified single-pass final output
    this.tmpInvViewProj
      .copy(this.core.camera.matrixWorld)
      .multiply(this.core.camera.projectionMatrixInverse);
    this.finalMat.uniforms.tScene.value = this.sceneRT.texture;
    this.finalMat.uniforms.tDepth.value = activeDepthTex;
    this.finalMat.uniforms.tAo.value = finalAoTex;
    this.finalMat.uniforms.uHasAo.value = finalAoTex ? 1.0 : 0.0;
    this.finalMat.uniforms.uInvViewProj.value.copy(this.tmpInvViewProj);
    this.finalMat.uniforms.uCamPos.value.copy(this.core.camera.position);
    this.finalMat.uniforms.tBloom.value = finalBloomTex;
    this.finalMat.uniforms.uHasBloom.value = finalBloomTex && strength > 0.005 ? 1.0 : 0.0;
    this.finalMat.uniforms.uTexelSize.value.set(1 / this.pixelWidth, 1 / this.pixelHeight);
    this.fsQuad.material = this.finalMat;
    renderer.setRenderTarget(prevTarget);
    renderer.render(this.orthoScene, this.orthoCam);
  }

  public dispose(): void {
    this.unsubResize();
    this.unsubExposure();
    this.sceneRT.dispose();
    this.opaqueRT.dispose();
    this.ssaoRT?.dispose();
    this.ssaoBlurRT?.dispose();
    for (const rt of this.bloomDownRTs) rt.dispose();
    for (const rt of this.bloomUpRTs) rt.dispose();
    this.quadGeo.dispose();
    this.ssaoMat.dispose();
    this.ssaoBlurMat.dispose();
    this.prefilterMat.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.copyDepthMat.dispose();
    this.finalMat.dispose();
  }
}
