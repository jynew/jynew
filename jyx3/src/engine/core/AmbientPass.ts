// One reduced-resolution pass for ambient occlusion and light scattered between
// the camera and the surface. The alpha channel stores log depth for upsampling.
export const ambientPass = /* glsl */ `
  #include <common>
  #include <packing>
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform vec2 uPixel;
  uniform vec3 uCamera;
  uniform float uRadius;
  #if SHAFT_STEPS > 0
    uniform sampler2D tSun, tCloud;
    uniform mat4 uViewToSun;
    uniform vec2 uMapOrigin, uCloudDrift;
    uniform float uMapWidth, uShaftLength;
  #endif

  vec3 viewPoint(vec2 uv) {
    float rawDepth = clamp(textureLod(tDepth, uv, 0.).r, 0., 1.);
    float z = -perspectiveDepthToViewZ(rawDepth, uCamera.x, uCamera.y);
    return vec3((uv - .5) / (uPixel * uCamera.z), -1.) * max(z, 1e-4);
  }

  // Choose the neighbour on the same surface. Using dFdx alone at silhouettes
  // turns a wall behind the player into part of their shoulder.
  vec3 slope(vec3 p, vec2 uv, vec2 stepUv) {
    vec3 a = viewPoint(uv + stepUv) - p;
    vec3 b = p - viewPoint(uv - stepUv);
    return abs(a.z) < abs(b.z) ? a : b;
  }

  float obscurance(vec2 uv, vec3 p, float rotation) {
    vec3 n = cross(slope(p, uv, vec2(uPixel.x, 0.)), slope(p, uv, vec2(0., uPixel.y)));
    n *= inversesqrt(max(dot(n,n), 1.e-15));
    float radius = clamp(uCamera.z * uRadius / -p.z, 4., 64.);
    float bias = max(.003, -.6 * p.z / uCamera.z);
    vec2 axis = vec2(cos(rotation), sin(rotation));
    float sum = 0.;
    for (int i = 0; i < AO_SAMPLES; ++i) {
      float f = (float(i) + .5) / float(AO_SAMPLES);
      vec2 offset = round(axis * (1.5 + radius * f * (.42 + .58 * f)));
      vec3 delta = viewPoint(uv + uPixel * offset) - p;
      float d2 = dot(delta, delta);
      float cosine = max(0., (dot(n, delta) - bias) * inversesqrt(max(d2, 1.e-7)) - .045);
      sum += cosine * (1. - smoothstep(.06, 1., d2 / (uRadius * uRadius)));
      axis = mat2(-.737369, .675490, -.675490, -.737369) * axis;
    }
    return min(.56, sum * (2.5 / float(AO_SAMPLES)));
  }

  #if SHAFT_STEPS > 0
    // Trace through the *same* packed, orthographic shadow map used by the sun.
    // Sampling along the sight line also works when the sun is outside the frame.
    vec2 sunlight(vec3 p, float jitter) {
      if (uShaftLength <= 0.) return vec2(0., .5);
      vec3 start = (uViewToSun * vec4(p, 1.)).xyz;
      float reach = min(uShaftLength, -p.z * .52);
      vec3 stepSun = (uViewToSun * vec4(normalize(-p) * reach, 0.)).xyz / float(SHAFT_STEPS);
      // Project the pattern into the sun's plane and cancel frustum snapping.
      vec2 st = (start.xy - uMapOrigin) * uMapWidth;
      vec2 cloud = textureLod(tCloud, st * .0105 + uCloudDrift, 2.).rg;
      float coverage = smoothstep(.20, .76, .78 * cloud.r + .22 * cloud.g);
      // Thinner openings in the canopy modulate only the scattered light.
      // Integrating across the ray keeps wisps aligned with the light, even
      // when the camera pivots. Don't lay a constant veil over open ground.
      float sun = 0.;
      for (int i = 0; i < SHAFT_STEPS; ++i) {
        vec3 q = start + (float(i) + jitter) * stepSun;
        float depth = unpackRGBAToDepth(textureLod(tSun, q.xy, 0.));
        float inside = 1. - smoothstep(.40, .50, max(abs(q.x - .5), abs(q.y - .5)));
        vec2 sampleAt = (q.xy - uMapOrigin) * uMapWidth;
        float gap = textureLod(tCloud, sampleAt * .015 + uCloudDrift + vec2(.7, .41), 1.).g;
        sun += step(q.z - .00018, depth) * inside * smoothstep(.39, .66, gap);
      }
      return vec2(sun / float(SHAFT_STEPS), coverage);
    }
  #endif

  void main() {
    vec2 uv = (floor(vUv / uPixel) + .5) * uPixel;
    vec3 p = viewPoint(uv);
    if (-p.z >= uCamera.y * .99) { gl_FragColor = vec4(0., 0., .5, 1.); return; }
    float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    float ao = obscurance(uv, p, jitter * 6.283185);
    vec2 light = vec2(0., .5);
    #if SHAFT_STEPS > 0
      light = sunlight(p, jitter);
    #endif
    gl_FragColor = vec4(ao, light, log2(max(-p.z, 1e-4)) * .10 + .20);
  }
`;

// A depth-aware 2x2 resolve keeps the fine ink silhouettes and small leaves
// independent of the lower-resolution field behind them.
export const resolveAmbient = /* glsl */ `
  uniform sampler2D tAmbient;
  uniform vec2 uAmbientPixel;
  uniform float uOcclusion, uClouds, uShafts, uAir, uFocusDepth;
  uniform vec3 uSunlight, uAirTint;
  vec4 gatherAmbient(vec2 uv, float z, float w) {
    vec4 s = texture2D(tAmbient, uv);
    float gap = max(0., abs(s.a - z) - .002);
    float weight = w / (1. + 68000. * gap * gap);
    return vec4(s.rgb, 1.) * weight;
  }
  vec3 illuminate(vec3 color, float depth, float response) {
    if (depth >= uCamera.y * .99) return color;
    float z = log2(depth) * .10 + .20;
    vec2 grid = vUv / uAmbientPixel - .5;
    vec2 f = mix(vec2(.12), vec2(.88), fract(grid));
    vec2 base = (floor(grid) + .5) * uAmbientPixel;
    vec4 sum = gatherAmbient(base, z, (1. - f.x) * (1. - f.y))
             + gatherAmbient(base + vec2(uAmbientPixel.x, 0.), z, f.x * (1. - f.y))
             + gatherAmbient(base + vec2(0., uAmbientPixel.y), z, (1. - f.x) * f.y)
             + gatherAmbient(base + uAmbientPixel, z, f.x * f.y);
    vec3 field = sum.rgb / max(.001, sum.w);
    float ao = response * min(.72, field.r * uOcclusion * smoothstep(.01, .38, sum.w));
    color *= 1. - ao * vec3(1., .94, .84);
    #if SHAFT_STEPS > 0
      float pool = field.b;
      float beam = smoothstep(.18, .88, field.g) * mix(.32, 1., pool);
      color *= 1. + uClouds * (pool - .50) * vec3(1.12, .96, .68);
      float value = dot(color, vec3(.25,.6,.15));
      color += uSunlight * uShafts * response * (beam * beam) * (.088 - .055 * ao)
             * smoothstep(.015, .11, value) * (1. - .76 * smoothstep(.38, .82, value));
    #endif
    float distanceFade = smoothstep(1.02, 1.78, depth / max(1., uFocusDepth));
    return mix(color, uAirTint, distanceFade * uAir);
  }
`;
