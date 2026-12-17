import * as THREE from 'three';
import type { PropKind } from '../../core/schema/modSchema';
import { type ModelBuilder, propGeometry } from './ModelBuilder';
import { patchStylizedWuxiaLambert } from './NativeMaterialSystem';

const tile = [0x344959, 0x3c5360, 0x435a65, 0x394d5c];
const ridge = 0x71878a;
const brass = 0xd3a45c;
const timber = 0x542e24;
const stone = 0x818585;
const V = THREE.Vector3;

function circle(count: number, radius: number, y: number): THREE.Vector3[] {
  return Array.from({ length: count }, (_, i) => {
    const a = (i + 0.5) * 2 * Math.PI / count;
    return new V(Math.sin(a) * radius, y, Math.cos(a) * radius);
  });
}

function rectangle(x: number, y: number, z: number): THREE.Vector3[] {
  return [new V(x, y, z), new V(x, y, -z), new V(-x, y, -z), new V(-x, y, z)];
}

/** Rows of concave clay tiles share one silhouette. Roll up the four corners,
 * lift the seams and close the eaves with a band of painted timber. */
function roof(b: ModelBuilder, eave: THREE.Vector3[], rise: number, halfRidge = 0) {
  const peak = eave.map(p => new V(Math.sign(p.x) * halfRidge, p.y + rise, 0));
  const lip = Math.min(0.32, rise * 0.27);
  for (let i = 0; i < eave.length; ++i) {
    const next = (i + 1) % eave.length;
    const n = Math.max(3, Math.round(eave[i].distanceTo(eave[next]) / 0.26));
    const at = (u: number, v: number, lift = 0) => {
      const outer = eave[i].clone().lerp(eave[next], u);
      const inner = peak[i].clone().lerp(peak[next], u);
      const p = outer.lerp(inner, v);
      p.y -= v * (1 - v) * rise * 0.71;
      p.y += lip * Math.abs(2 * u - 1) ** 4 * (1 - v) ** 2 + lift;
      return p;
    };
    for (let k = 0; k < n; ++k) {
      const u = k / n, end = (k + 1) / n;
      const tint = tile[(k + i * 3) % tile.length];
      for (let j = 0; j < 4; ++j) {
        const lo = j / 4, hi = (j + 1) / 4;
        b.face(tint, at(u, lo), at(end, lo), at(end, hi), at(u, hi));
        b.face(0x596e78, at(u, lo, 0.018), at(u + 0.18 / n, lo, 0.018),
          at(u + 0.18 / n, hi, 0.018), at(u, hi, 0.018));
      }
      b.face(timber, at(u, 0), at(end, 0), at(end, 0, -0.128), at(u, 0, -0.128));
      b.face(ridge, at(u, 0, 0.027), at(end, 0, 0.027), at(end, 0, -0.046), at(u, 0, -0.046));
    }
    for (let j = 0; j < 4; ++j) {
      b.rod(ridge, at(0, j / 4, 0.021), at(0, (j + 1) / 4, 0.021), 0.061, 0.057, 5);
    }
    const tip = at(0, 0, 0.02);
    b.rod(brass, tip, tip.clone().add(new V(tip.x * 0.033, 0.157, tip.z * 0.033)), 0.061, 0.025);
  }
  if (halfRidge) {
    const y = peak[0].y;
    b.box(ridge, 0, y, 0, 2 * halfRidge + 0.4, 0.164, 0.16);
    for (const sign of [-1, 1]) {
      b.box(0x4a6673, (halfRidge + 0.13) * sign, y + 0.081, 0, 0.38, 0.22, 0.19, sign * 0.54);
    }
  }
}

function column(b: ModelBuilder, red: number, x: number, z: number, base: number, top: number, r: number) {
  const a = new V(x, base, z), c = new V(x, top, z);
  b.rod(red, a, c, r, r * 0.91, 9);
  b.rod(stone, a, new V(x, base + 0.31, z), r * 1.52, r * 1.33, 8);
  for (const y of [base + 0.36, top - 0.32]) {
    b.rod(brass, new V(x, y, z), new V(x, y + 0.057, z), r * 1.06);
  }
  b.box(timber, x, top - 0.14, z, r * 3, 0.21, r * 3);
  b.box(red, x, top, z, r * 3.8, 0.14, r * 3.8);
}

function hall(b: ModelBuilder, red: number, plaster: number) {
  b.box(stone, 0, 0.17, 0, 7.2, 0.34, 5.4);
  b.box(0xa8a59a, 0, 0.09, 2.92, 2.24, 0.18, 0.55);
  b.box(plaster, 0, 1.86, 0, 6.6, 3.05, 4.8);
  b.box(timber, 0, 3.29, 0, 7.03, 0.24, 5.17);
  b.box(timber, 0, 0.49, 0, 6.7, 0.29, 4.91);
  for (const s of [-1, 1]) {
    for (const z of [-2.38, 2.38]) {
      for (const x of [0.85, 3.28]) column(b, red, s * x, z, 0.33, 3.25, 0.121);
      b.box(timber, s * 2.064, 1.91, z * 1.02, 1.87, 1.42, 0.12);
      b.box(0xead09a, s * 2.064, 1.91, z * 1.051, 1.67, 1.22, 0.04);
      for (let i = -3; i <= 3; ++i) b.box(timber, s * 2.064 + i * 0.21, 1.91, z * 1.064, 0.044, 1.22, 0.06);
      for (const y of [1.51, 2.31]) b.box(timber, s * 2.064, y, z * 1.067, 1.67, 0.05, 0.042);
    }
    b.box(red, s * 0.384, 1.52, 2.43, 0.739, 2.38, 0.18);
    for (const y of [0.55, 1.43, 2.5]) b.box(timber, s * 0.384, y, 2.53, 0.739, 0.087, 0.071);
    b.oval(brass, s * 0.15, 1.63, 2.56, 0.073, 0.088, 0.03);
    b.box(timber, s * 3.313, 1.97, 0, 0.05, 1.34, 2.3);
    b.box(0xf4dea0, s * 3.349, 1.97, 0, 0.05, 1.14, 2.1);
    for (let k = -4; k <= 4; k++) b.box(timber, s * 3.39, 1.97, k * 0.22, 0.06, 1.16, 0.052);
  }
  b.box(timber, 0, 2.81, 2.43, 1.83, 0.22, 0.22);
  roof(b, rectangle(4.08, 3.37, 3.08), 1.8, 2.53);
}

function gate(b: ModelBuilder, red: number) {
  for (const s of [-1, 1]) {
    const x = 2.4 * s;
    column(b, red, x, 0, 0.04, 4.57, 0.231);
    b.box(stone, x, 0.117, 0, 0.82, 0.234, 0.82);
    b.box(red, x, 4.27, 0, 1.38, 0.172, 0.59);
    b.box(0x2c635e, x, 4.47, 0, 1.68, 0.174, 0.67);
    b.box(red, s * 2.91, 3.73, 0, 0.05, 0.56, 0.052);
    b.oval(0xdc3522, s * 2.91, 3.41, 0, 0.192, 0.236, 0.192);
    b.box(brass, s * 2.91, 3.13, 0, 0.066, 0.174, 0.066);
    b.box(brass, 0, 4.089, s * 0.303, 1.48, 0.645, 0.08);
    b.box(0x173036, 0, 4.089, s * 0.356, 1.394, 0.558, 0.039);
    b.box(brass, 0, 4.089, s * 0.38, 0.213, 0.213, 0.033, Math.PI / 4);
  }
  b.box(red, 0, 4.012, 0, 6.3, 0.31, 0.52);
  b.box(0x196361, 0, 4.29, 0, 5.06, 0.3, 0.35);
  b.box(timber, 0, 4.54, 0, 6.32, 0.236, 0.66);
  roof(b, rectangle(3.42, 4.65, 0.99), 0.72, 2.52);
}

function tower(b: ModelBuilder, red: number, pagoda: boolean) {
  const sides = pagoda ? 8 : 6;
  b.tube(stone, 0.22, pagoda ? 3.11 : 3.48, pagoda ? 3.42 : 3.74, 0.44);
  b.tube(0xacaba0, 0.516, 2.92, 3.06, 0.163);
  for (let i = 0; i < (pagoda ? 3 : 1); ++i) {
    const y = 0.59 + i * 2.17, h = pagoda ? 1.84 : 2.83;
    const r = pagoda ? 1.94 - i * 0.34 : 2.55;
    if (pagoda) {
      b.part(new THREE.CylinderGeometry(r * 0.91, r * 0.94, h, sides, 1, false, Math.PI / sides),
        0xe7d8b6, 0, y + h / 2, 0);
      b.tube(timber, y, r + 0.14, r + 0.14, 0.22);
    }
    const posts = circle(sides, r, y);
    for (let j = 0; j < sides; ++j) {
      const start = posts[j], end = posts[(j + 1) % sides];
      column(b, red, start.x, start.z, y, y + h, pagoda ? 0.091 : 0.145);
      b.rod(timber, start.clone().setY(y + h - 0.17), end.clone().setY(y + h - 0.17), 0.132, 0.132, 4);
      if (j !== sides - 1 || pagoda) {
        for (const t of [0.115, 0.691]) b.rod(red, start.clone().setY(y + t), end.clone().setY(y + t), 0.072);
        for (let k = 1; k < 6; ++k) {
          const p = start.clone().lerp(end, k / 6);
          b.rod(timber, p, p.clone().setY(y + 0.69), 0.033);
        }
      }
      if (pagoda) {
        const p = start.clone().lerp(end, 0.5).multiplyScalar(0.942);
        b.part(new THREE.BoxGeometry(r * 0.29, 0.87, 0.055).rotateY(Math.atan2(p.x, p.z)), 0x292b32, p.x, y + 1.03, p.z);
      }
    }
    roof(b, circle(sides, r * 1.68, y + h), pagoda ? 0.84 : 1.3);
  }
  if (!pagoda) {
    b.tube(timber, 4.46, 1.07, 1.12, 0.49);
    roof(b, circle(6, 2.65, 4.53), 1.05);
    b.tube(timber, 0.964, 0.31, 0.44, 0.73);
    b.tube(0xb5814a, 1.35, 0.902, 0.92, 0.12);
  }
  const peak = pagoda ? 7.61 : 5.58;
  b.oval(brass, 0, peak + 0.083, 0, 0.241, 0.18, 0.241);
  b.tube(brass, peak + 0.37, 0.013, 0.154, 0.55);
}

function bridge(b: ModelBuilder, color: number) {
  b.box(timber, 0, 0.421, 0, 2.61, 0.22, 6.12);
  for (let i = -8; i <= 8; ++i) {
    b.box(i % 2 ? 0x9b6647 : 0x875640, 0, 0.563, i * 0.365, 2.8, 0.154, 0.35);
  }
  for (const s of [-1, 1]) {
    const x = 1.26 * s;
    for (const y of [0.763, 1.202]) b.box(color, x, y, 0, 0.115, 0.092, 6.1);
    b.box(brass, x, 1.264, 0, 0.13, 0.03, 6.12);
    for (let i = -3; i <= 3; ++i) {
      b.box(color, x, 0.942, i, 0.17, 0.781, 0.17);
      b.box(brass, x, 1.362, i, 0.191, 0.081, 0.191);
      if (i !== 3) b.box(color, x, 0.98, i + 0.5, 0.081, 0.441, 0.071);
    }
    for (const z of [-2.8, 2.8]) b.box(stone, x * 0.83, 0.184, z, 0.55, 0.369, 0.59);
  }
}

function lamp(b: ModelBuilder, color: number) {
  b.tube(color, 0.148, 0.283, 0.331, 0.281);
  b.tube(color, 0.935, 0.154, 0.177, 1.39);
  for (const y of [0.34, 1.54]) b.tube(0x565961, y, 0.195, 0.195, 0.091);
  b.box(timber, 0, 1.672, 0, 0.59, 0.151, 0.59);
  for (const x of [-0.205, 0.205]) for (const z of [-0.205, 0.205]) {
    b.box(timber, x, 1.98, z, 0.047, 0.58, 0.047);
  }
  roof(b, rectangle(0.44, 2.255, 0.44), 0.306);
  b.oval(brass, 0, 2.594, 0, 0.061, 0.082, 0.061);
}

export function buildStructure(kind: Extract<PropKind, 'gate' | 'house' | 'pavilion' | 'pagoda' | 'bridge' | 'lantern'>, tint?: number) {
  const shape = propGeometry(kind, tint, b => {
    const red = kind === 'house' ? 0x81372c : tint ?? 0x92322a;
    if (kind === 'house') hall(b, red, tint ?? 0xf0e4ca);
    else if (kind === 'gate') gate(b, red);
    else if (kind === 'bridge') bridge(b, red);
    else if (kind === 'lantern') lamp(b, tint ?? stone);
    else tower(b, red, kind === 'pagoda');
  });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  patchStylizedWuxiaLambert(mat, { surface: 'architecture', wrap: 0.19, brightness: 0.96 });
  const mesh = new THREE.Mesh(shape, mat);
  mesh.name = 'Architecture_' + kind;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// Small scene objects share the same timber, bronze and glazed stone palette.
// Their dimensions and hinge origins are part of the placement contract.
function chest(b: ModelBuilder, lid: boolean) {
  const lacquer = 0x9b3821;
  if (lid) {
    b.box(timber, 0, 0.045, 0.32, 0.98, 0.09, 0.68);
    b.box(lacquer, 0, 0.131, 0.32, 0.946, 0.106, 0.643);
    b.box(brass, 0, 0.013, 0.32, 0.987, 0.022, 0.691);
    for (const s of [-1, 1]) {
      b.box(brass, 0.334 * s, 0.104, 0.32, 0.066, 0.178, 0.666);
      b.box(timber, 0.334 * s, 0.09, 0.655, 0.027, 0.037, 0.012);
    }
    b.box(brass, 0, 0.012, 0.67, 0.17, 0.165, 0.042);
    b.box(0x583127, 0, -0.021, 0.694, 0.022, 0.067, 0.012);
    return;
  }
  b.box(timber, 0, 0.067, 0, 0.945, 0.125, 0.647);
  b.box(brass, 0, 0.122, 0, 0.951, 0.026, 0.657);
  for (const s of [-1, 1]) {
    b.box(lacquer, 0, 0.338, s * 0.298, 0.936, 0.413, 0.051);
    b.box(lacquer, s * 0.445, 0.338, 0, 0.05, 0.413, 0.58);
    b.box(brass, s * 0.334, 0.338, 0, 0.066, 0.441, 0.663);
    b.box(brass, s * 0.447, 0.528, 0, 0.055, 0.061, 0.652);
    b.box(brass, 0, 0.528, s * 0.302, 0.942, 0.061, 0.055);
    for (const y of [0.181, 0.462]) {
      b.box(timber, s * 0.334, y, 0.334, 0.026, 0.026, 0.014, Math.PI / 4);
    }
  }
  b.box(0x412226, 0, 0.177, 0, 0.842, 0.136, 0.548);
  b.box(brass, 0, 0.381, 0.336, 0.167, 0.166, 0.03, Math.PI / 4);
}

function bed(b: ModelBuilder) {
  const red = 0x792f21, silk = 0xffe6bb;
  for (const s of [-1, 1]) {
    for (const end of [-1, 1]) {
      const x = s * 0.64, z = end * 1.035;
      b.box(timber, x, 0.236, z, 0.117, 0.472, 0.117);
      b.box(brass, x, 0.126, z, 0.122, 0.024, 0.122);
    }
    b.box(red, s * 0.637, 0.308, 0, 0.087, 0.174, 2.0);
    b.box(red, 0, 0.308, s * 1.03, 1.24, 0.174, 0.083);
    b.box(red, s * 0.64, 0.642, -1.035, 0.117, 0.412, 0.117);
  }
  for (let i = -3; i <= 3; ++i) b.box(red, 0.167 * i, 0.641, -1.034, 0.033, 0.38, 0.046);
  b.box(timber, 0, 0.792, -1.035, 1.4, 0.085, 0.095);
  b.box(brass, 0, 0.845, -1.035, 1.4, 0.022, 0.095);
  b.box(timber, 0, 0.429, 0, 1.391, 0.071, 2.11);
  b.box(silk, 0, 0.501, 0, 1.227, 0.086, 1.926);
  b.box(0x276665, 0, 0.526, 0.304, 1.254, 0.146, 1.318);
  b.box(0x76a692, 0, 0.579, -0.273, 1.284, 0.106, 0.213);
  for (const z of [-0.19, 0.774, 0.853]) b.box(brass, 0, 0.582, z, 1.267, 0.057, 0.024);
  b.oval(silk, 0, 0.594, -0.674, 0.507, 0.11, 0.227);
}

function stele(b: ModelBuilder) {
  b.box(stone, 0, 0.091, 0, 1.053, 0.182, 0.481);
  b.box(ridge, 0, 0.237, 0, 0.94, 0.119, 0.387);
  b.box(0x485966, 0, 1.084, 0, 0.802, 1.58, 0.28);
  b.box(stone, 0, 1.842, 0, 0.951, 0.107, 0.362);
  b.oval(ridge, 0, 1.878, 0, 0.426, 0.209, 0.167);
  for (const s of [-1, 1]) {
    b.box(ridge, s * 0.345, 1.032, 0, 0.071, 1.49, 0.311);
    const z = s * 0.146;
    b.box(0x283742, 0, 1.041, z, 0.54, 1.281, 0.017);
    for (const a of [-1, 1]) {
      b.box(brass, a * 0.131, 1.034, z * 1.09, 0.029, 0.41, 0.012, a * 0.64);
      b.box(brass, a * 0.131, 0.721, z * 1.09, 0.029, 0.41, 0.012, -a * 0.64);
    }
    b.oval(brass, 0, 1.387, z * 1.085, 0.109, 0.109, 0.018);
  }
}

function altar(b: ModelBuilder, tint?: number) {
  const jade = tint ?? 0x496a6d;
  const step = (r: number, y: number, h: number, color: number) =>
    b.part(new THREE.CylinderGeometry(r, r, h, 8), color, 0, y, 0);
  step(2.8, 0.092, 0.184, jade);
  step(2.665, 0.231, 0.154, stone);
  step(2.56, 0.335, 0.086, jade);
  step(2.555, 0.385, 0.027, brass);
  step(2.53, 0.473, 0.154, jade);
  step(2.29, 0.552, 0.011, 0x9f9c86);
  step(1.824, 0.556, 0.013, brass);
  step(1.779, 0.566, 0.012, jade);
  step(0.815, 0.599, 0.18, brass);
  step(0.773, 0.68, 0.074, jade);
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const p = (r: number) => new V(Math.cos(angle) * r, 0.582, Math.sin(angle) * r);
    b.rod(brass, p(0.81), p(1.37), 0.026, 0.036);
    const tip = p(1.501);
    b.oval(brass, tip.x, tip.y, tip.z, 0.067, 0.026, 0.067);
    const foot = p(2.315);
    b.rod(jade, foot, foot.clone().setY(0.848), 0.137, 0.106);
    b.oval(brass, foot.x, 0.845, foot.z, 0.123, 0.064, 0.123);
  }
}

export function buildFurnishing(kind: 'chest' | 'chestLid' | 'stele' | 'bed' | 'altar', tint?: number) {
  const shape = propGeometry(kind, tint, b => {
    if (kind === 'altar') altar(b, tint);
    else if (kind === 'stele') stele(b);
    else if (kind === 'bed') bed(b);
    else chest(b, kind === 'chestLid');
  });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  patchStylizedWuxiaLambert(mat, { surface: 'architecture', wrap: 0.23 });
  const mesh = new THREE.Mesh(shape, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
