import * as THREE from 'three';
import { type ModelBuilder, propGeometry } from './ModelBuilder';
import { patchStylizedWuxiaLambert } from './NativeMaterialSystem';

const V = THREE.Vector3;
type Kind = 'bamboo' | 'pine' | 'blossom_tree' | 'rock';

function offset(p: THREE.Vector3, a: number, r: number, y: number) {
  return new V(p.x + Math.cos(a) * r, p.y + y, p.z + Math.sin(a) * r);
}

function bamboo(b: ModelBuilder, tint: number | undefined) {
  const leaf = tint ?? 0x31845e;
  for (let k = 0; k < 5; ++k) {
    const a = k * 2.4, h = 3.73 + k * 0.39;
    const root = offset(new V(), a, 0.37, -0.04);
    const tip = offset(root, a, 0.11 + 0.118 * k, h);
    b.rod(tint ?? 0x4e8853, root, tip, 0.081, 0.032, 7);
    for (let j = 1; j <= 9; ++j) {
      const p = root.clone().lerp(tip, j / 9.1);
      const r = 0.092 - j * 0.005;
      b.rod(0x94b568, p, p.clone().setY(p.y + 0.044), r, r * 0.93);
      if (j < 4) continue;
      const dir = a + 2.34 * j;
      const branch = offset(p, dir, 0.52 - 0.025 * j, 0.29);
      b.rod(leaf, p, branch, 0.025, 0.006, 4);
      for (let i = 0; i < 8; ++i) {
        const start = branch.clone().lerp(p, i / 14);
        const phi = dir + (i % 2 ? 1 : -1) * (0.28 + i * 0.219);
        const spine = offset(start, phi, 0.22, 0.18 - 0.027 * i);
        const end = offset(start, phi, 0.49 + 0.061 * Math.sin(i * k), 0.18 - 0.072 * i);
        b.face(i % 3 === 0 ? 0x85ae54 : leaf, start, offset(spine, phi + 1.57, 0.058, -0.014), end);
        b.face(i % 3 === 0 ? leaf : 0x236250, start, end, offset(spine, phi - 1.57, 0.039, 0.013));
      }
    }
  }
}

function tree(b: ModelBuilder, blossom: boolean, tint?: number) {
  const bark = blossom ? 0x553735 : 0x614638;
  const leaf = new THREE.Color(tint ?? (blossom ? 0xe8838c : 0x216456));
  const sun = new THREE.Color(blossom ? 0xffd2b5 : 0x8cae51);
  const shade = new THREE.Color(blossom ? 0x933657 : 0x103d38);
  const canopy = (p: THREE.Vector3, a: number, size: number, band: number) => {
    // Overlapping lobes of different silhouettes. Peripheral folded leaves
    // retain readable colour breaks even when the projected canopy is tiny.
    for (let i = 0; i < 6; ++i) {
      const phi = a + 2.4 * i;
      const mid = offset(p, phi, i ? size * 0.52 : 0, i ? Math.sin(phi) * 0.139 : size * 0.21);
      const s = size * (i ? 0.53 : 0.68);
      const t = THREE.MathUtils.clamp(band * 0.64 + (i ? 0 : 0.4) + 0.22 * Math.cos(phi), 0, 1);
      const color = shade.clone().lerp(leaf, Math.min(1, t * 2.7)).lerp(sun, Math.max(0, t - 0.4) * 1.21);
      const lobe = new THREE.IcosahedronGeometry(1, 0).rotateY(phi).scale(s, s * (blossom ? 0.8 : 0.45), s * 0.88);
      b.part(lobe, color.getHex(), mid.x, mid.y, mid.z);
      for (let j = 0; j < 13; ++j) {
        const direction = phi + 2.4 * j;
        const d = (j % 4) / 4;
        const pos = offset(mid, direction, s * (0.38 + d * 0.65), s * (0.51 - d * 0.44) * (blossom ? 1.2 : 0.77));
        const accent = color.clone().lerp(sun, j % 4 === 0 ? 0.37 : 0.09).getHex();
        if (blossom) {
          for (let k = 0; k < 5; ++k) {
            const a = direction + k * 1.25664;
            b.face(k === 1 ? color.getHex() : accent, pos,
              offset(pos, a + 0.58, 0.096 * size, 0.037),
              offset(pos, a, 0.147 * size, 0.059),
              offset(pos, a - 0.58, 0.096 * size, 0.037));
          }
        } else {
          for (const side of [-1, 0, 1]) {
            const angle = direction + side * 0.57;
            const tip = offset(pos, angle, size * 0.41, (0.5 - d) * size * 0.26);
            b.face(side ? accent : color.getHex(), pos, offset(pos, angle + 0.49, size * 0.28, 0.047),
              tip, offset(pos, angle - 0.39, size * 0.25, 0.023));
          }
        }
      }
    }
  };
  const trunk = [new V(0, -0.08, 0), new V(-0.19, 1.21, 0.098),
    new V(0.2, 2.28, -0.09), new V(-0.067, 3.16, 0.08), new V(0.28, blossom ? 3.89 : 4.38, -0.16)];
  for (let i = 0; i < 4; i++) {
    b.rod(bark, trunk[i], trunk[i + 1], 0.23 - i * 0.047, 0.184 - i * 0.043, 8);
    const toe = offset(trunk[0], i * 1.57, 0.69, 0.099);
    b.rod(bark, toe, trunk[0].clone().setY(0.44), 0.018, 0.15);
  }
  for (let j = 0; j < 9; j++) {
    const dir = j * 2.399 + 0.42;
    const idx = 1 + Math.floor(j / 3);
    const start = trunk[idx].clone().lerp(trunk[idx + 1], (j % 3) * 0.23);
    const radius = (blossom ? 1.26 : 1.46) - 0.077 * j;
    const joint = offset(start, dir, 0.53 * radius, 0.167 + 0.24 * Math.cos(dir));
    const p = offset(joint, dir + 0.14, radius * 0.55, blossom ? 0.82 : 0.43);
    b.rod(bark, start, joint, 0.111 - 0.006 * j, 0.069, 7);
    b.rod(bark, joint, p, 0.072, 0.035);
    for (const side of [-1, 1]) b.rod(bark, joint, offset(p, dir + 1.57, side * 0.33, 0.058), 0.049, 0.018);
    canopy(p, dir, (blossom ? 0.92 : 0.766) + Math.sin(dir) * 0.143, 0.21 + j * 0.078);
  }
  canopy(trunk[4], 1, blossom ? 1.067 : 0.754, 1);
}

export function buildGardenProp(kind: Kind, tint?: number) {
  const shape = propGeometry(kind, tint, b => {
    if (kind === 'bamboo') bamboo(b, tint);
    else if (kind === 'rock') {
      for (const [x, z, s, a] of [[0, 0, 1.18, 0.16], [0.89, 0.61, 0.56, 0.55], [-0.83, 0.51, 0.44, -0.33]]) {
        const mass = new THREE.DodecahedronGeometry(s, 0).rotateZ(a).scale(1.19, 0.91, 0.96);
        b.part(mass, tint ?? 0x7e8481, x, s * 0.55, z);
        b.part(new THREE.IcosahedronGeometry(s * 0.73, 0).scale(1, 0.21, 0.85), 0x748348, x - s * 0.13, s * 1.314, z);
      }
    } else tree(b, kind === 'blossom_tree', tint);
  });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  patchStylizedWuxiaLambert(mat, kind === 'rock'
    ? { surface: 'architecture', wrap: 0.18 }
    : { normalLift: 0.42, wrap: 0.31, brightness: 1.05 });
  const mesh = new THREE.Mesh(shape, mat);
  mesh.name = 'Garden_' + kind;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function pondBorder(tint?: number) {
  const shape = propGeometry('pondBorder', tint, b => {
    for (let i = 0; i < 28; i++) {
      const a = i * Math.PI / 14;
      const slab = new THREE.BoxGeometry(0.568, 0.267, 0.37).rotateY(a);
      b.part(slab, tint ?? [0x627579, 0x7b8784, 0x88948e, 0x727e7b][i % 4],
        2.59 * Math.sin(a), 0.077, 2.59 * Math.cos(a));
    }
    for (let i = 0; i < 14; i++) {
      const a = 0.31 * i + (i > 6 ? 1.36 : 0);
      const r = 1.93 + Math.cos(24.53 * i) * 0.28;
      const x = r * Math.sin(a), z = r * Math.cos(a);
      const radius = 0.18 + 0.081 * Math.cos(i * 3.4);
      const leaf = new THREE.CircleGeometry(radius, 10, i * 2.1, 5.8).rotateX(-Math.PI * 0.5);
      b.part(leaf, i % 2 ? 0x537d45 : 0x80a64a, x, 0.102, z);
      if (i % 5 === 0) {
        for (let j = 0; j < 6; j++) {
          const theta = j * Math.PI / 3;
          const petal = new THREE.OctahedronGeometry(0.133).scale(0.47, 1, 0.35).rotateX(0.66).rotateY(theta);
          b.part(petal, 0xf0a6a2, x + Math.sin(theta) * 0.069, 0.164, z + Math.cos(theta) * 0.069);
        }
        b.oval(0xffd160, x, 0.201, z, 0.048, 0.034, 0.048);
      }
    }
  });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  patchStylizedWuxiaLambert(mat, { surface: 'architecture', wrap: 0.25 });
  const mesh = new THREE.Mesh(shape, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
