import * as THREE from 'three';
import type { SceneAtmosphere } from '../../core/schema/modSchema';

type Mode = NonNullable<SceneAtmosphere['particleMode']>;
const styles: Record<Mode, [number, number, string, number]> = {
  // shader, concentration per volume, base pigment, diameter in metres
  none:    [0,   0, '#ffffff', 0],
  motes:   [0, 225, '#fff1ac', .071],
  blossom: [1, 145, '#ffb3aa', .105],
  snow:    [2, 415, '#f1fbff', .086],
  firefly: [3, 115, '#e8ff85', .19],
  embers:  [4, 170, '#ff9143', .092],
  dust:    [5, 210, '#f6d8b4', .048],
  rain:    [6, 415, '#e4eef8', .34],
  hail:    [7, 260, '#f4f9ff', .1],
};

// Seeds stay in world space as the camera moves. Wrap just beyond the visible
// volume and fade both ends of each trajectory, including vertical travel.
const vertexShader = /* glsl */ `
  uniform vec3 uFocus;
  uniform vec4 uShelter;
  uniform float uTime, uWindTime, uScale, uSpan, uSize;
  uniform int uMode;
  varying float vPhase, vFade;
  void main() {
    float seed = position.x * 81.41 + position.z * 39.65;
    float speed = .55 + .8 * fract(seed);
    float t = uTime * speed;
    float w = uWindTime * speed;
    float phase = seed + t;
    bool precip = uMode == 6 || uMode == 7;
    bool falling = uMode == 1 || uMode == 2 || precip;
    float drift = precip ? .22 : falling ? .56 : uMode == 3 ? .075 : .14;
    float rise = uMode == 6 ? -7.5 : uMode == 7 ? -5.2 : uMode == 1 ? -.53 : uMode == 2 ? -1.05 : uMode == 4 ? .57 : .043;
    vec3 span = vec3(26., falling ? 10. : 6., 26.) * uSpan;
    vec3 p = position * span;
    p.xz += vec2(w, .29 * w) * drift + vec2(sin(seed + w), cos(seed + w * .72)) * drift;
    if (uMode == 3) p.xz += vec2(cos(.78 * phase), sin(.63 * phase)) * .8;
    p.y += rise * t + (precip ? 0. : falling ? .047 : .23) * sin(phase * .87);
    vec3 local = fract((p - uFocus) / span + vec3(.5, .22, .5));
    vec3 world = uFocus + (local - vec3(.5, .22, .5)) * span;
    vec3 edge = smoothstep(vec3(0.), vec3(.13), min(local, 1. - local));
    vec4 view = viewMatrix * vec4(world, 1.);
    vFade = edge.x * edge.y * edge.z * smoothstep(1.8, 4.5, -view.z);
    vec2 outside = abs(world.xz - uShelter.xy) - uShelter.zw;
    vFade *= smoothstep(-.35, .75, max(outside.x, outside.y));
    vPhase = phase;
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(uSize * uSpan * uScale * (.62 + .52 * fract(seed * 1.31))
                        / max(.5, -view.z), 1.5, 24.);
  }
`;

const fragmentShader = /* glsl */ `
  uniform int uMode;
  uniform vec3 uPigment;
  varying float vPhase, vFade;
  void main() {
    vec2 uv = gl_PointCoord * 2. - 1.;
    float r2 = dot(uv, uv);
    float alpha = 1. - smoothstep(.0, .94, r2);
    vec3 col = uPigment;
    if (uMode == 1) {
      float a = vPhase * 1.7;
      vec2 cs = vec2(cos(a), sin(a));
      vec2 p = vec2(dot(uv, cs.yx * vec2(-1.,1.)), dot(uv, cs));
      p.x *= 1.25 + .9 * abs(sin(vPhase));
      p.x += .45 * p.y * p.y;
      alpha = 1. - smoothstep(.48, .9, dot(p,p));
      col = mix(col, vec3(1., .84, .72), .5 + .5 * p.y);
    } else if (uMode == 2) {
      alpha = (1. - smoothstep(.12, .85, r2)) * .84;
    } else if (uMode == 6) {
      // Rain: a thin, slightly slanted vertical streak inside the point sprite.
      float x = uv.x + .12 * uv.y;
      alpha = (1. - smoothstep(.06, .2, abs(x))) * (1. - smoothstep(.6, 1., abs(uv.y))) * .8;
    } else if (uMode == 7) {
      // Hail: small hard pellets with a bright core.
      alpha = 1. - smoothstep(.25, .6, r2);
      col = mix(col, vec3(1.), exp(-r2 * 9.));
    } else {
      bool hot = uMode == 3 || uMode == 4;
      float pulse = .52 + .45 * sin(vPhase * (hot ? 2.35 : 1.5));
      float core = exp(-r2 * (hot ? 23. : 8.));
      alpha = (core + alpha * (hot ? .24 : .35)) * (hot ? pulse : .46 + .45 * pulse);
      col *= (hot ? 2.5 : uMode == 5 ? .92 : 1.58);
    }
    gl_FragColor = vec4(col, alpha * vFade);
  }
`;

export class AtmosphereParticles extends THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  readonly focus = new THREE.Vector3();
  private requested = 0;

  constructor(initialSeed = 12489) {
    const geometry = new THREE.BufferGeometry();
    const capacity = 2 * Math.max(...Object.values(styles).map((s) => s[1]));
    let seed = initialSeed;
    const seeds = Float32Array.from({ length: 3 * capacity }, () =>
      (seed = (seed * 16807) % 2147483647) / 2147483647);
    geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    super(geometry, new THREE.ShaderMaterial({
      uniforms: {
        uFocus: { value: null }, uShelter: { value: new THREE.Vector4(0, 0, -1, -1) },
        uTime: { value: 0 }, uWindTime: { value: 0 },
        uScale: { value: 1 }, uSpan: { value: 1 }, uMode: { value: 0 },
        uSize: { value: 0 }, uPigment: { value: new THREE.Color() },
      },
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
    }));
    this.name = 'AtmosphereParticles';
    this.material.uniforms.uFocus.value = this.focus;
    this.frustumCulled = false;
    this.visible = false;
    this.raycast = () => {};
  }

  setShelter(bounds?: THREE.Box3): void {
    const rect = this.material.uniforms.uShelter.value as THREE.Vector4;
    if (!bounds) rect.set(0, 0, -1, -1);
    else {
      const { min, max } = bounds;
      rect.set((min.x + max.x) / 2, (min.z + max.z) / 2, (max.x - min.x) / 2, (max.z - min.z) / 2);
    }
  }

  configure(mode: Mode, density: number, qualityScale: number, isWorld: boolean): void {
    const [index, count, pigment, size] = styles[mode];
    const u = this.material.uniforms;
    u.uMode.value = index;
    u.uPigment.value.set(pigment);
    u.uSize.value = size;
    u.uSpan.value = isWorld ? 2.3 : 1;
    this.material.blending = mode === 'firefly' || mode === 'embers' || mode === 'motes'
      ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.requested = density * count;
    this.setQuality(qualityScale);
  }

  setQuality(scale: number): void {
    const count = Math.round(this.requested * scale);
    this.geometry.setDrawRange(0, count);
    this.visible = count > 0;
  }

  update(t: number, windTime: number, scale: number): void {
    const u = this.material.uniforms;
    u.uTime.value = t;
    u.uWindTime.value = windTime;
    u.uScale.value = scale;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
