import * as THREE from 'three';
import { jadeMeshes } from '../pipeline/jadeMeshes';
import type { InkProfile } from './inkProfiles';

// Stone, clasp, cord. The model defines the base palette for the protagonist.
const palettes = {
  jade: null,
  azure: [0x55c3df, 0xceb68c, 0x1d7196],
  pearl: [0xe3f5e4, 0xafc4ca, 0xa14360],
  bronze: [0xf5a542, 0xb58251, 0x8b3922],
  ruby: [0xe65539, 0xe7bd65, 0x99362f],
};

// Authored in the same bind-pose reference as the portrait, with half the pupil
// spacing normalized to 36.667 mm. Depth is measured on the actual sash, not
// from the skeleton root. Passing the portrait fingerprint is a prerequisite.
type Cut = readonly [
  waist: number, front: number, hip: number, hem: number,
  style: 'clasp' | 'flower', palette: keyof typeof palettes, pendant?: boolean,
];
const cuts: Record<string, Cut> = {
  'ZhuJue1 1': [578, 195, 170, 718, 'clasp', 'jade', true],
  TaoLiuYi: [532, 106, 95, 842, 'clasp', 'azure', true],
  xiaolongnv: [585, 181, 151, 1675, 'flower', 'pearl', true],
  HuFei_mat: [565, 125, 100, 0, 'clasp', 'bronze'],
  wangyuyan: [563, 175, 139, 1500, 'flower', 'ruby', true],
  LingHuCho_mat: [632, 122, 102, 1645, 'clasp', 'pearl', true],
  HuangRong: [620, 193, 165, 897, 'flower', 'jade'],
  GJ1_mat: [692, 182, 157, 890, 'clasp', 'bronze'],
  'New Material 3': [540, 329, 302, 0, 'flower', 'azure', true],
  YangGuo_mat: [550, 176, 155, 835, 'clasp', 'bronze'],
  GuoJing: [504, 121, 94, 1130, 'clasp', 'ruby'],
  ZhangWuJi_mat: [589, 132, 107, 0, 'clasp', 'pearl'],
  GJ4_mat: [680, 162, 138, 1650, 'flower', 'ruby', true],
  GJ2_mat: [767, 182, 160, 0, 'clasp', 'azure', true],
  'New Material 1': [617, 351, 327, 1585, 'clasp', 'pearl'],
  DongFangBuBai: [640, 160, 149, 1695, 'flower', 'ruby', true],
  DiYun_mat: [601, 128, 105, 1540, 'clasp', 'bronze'],
  huoqingtong: [562, 176, 139, 0, 'flower', 'jade', true],
  ChengLingsu: [609, 188, 155, 1140, 'flower', 'jade'],
  azi: [537, 165, 123, 802, 'flower', 'azure', true],
  GJ5_mat: [738, 176, 154, 1650, 'clasp', 'bronze'],
};

export function clothLayout(material: string): THREE.Vector2 {
  const cut = cuts[material];
  return cut ? new THREE.Vector2(cut[0], cut[3]) : new THREE.Vector2(0, 0);
}

const dressed = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Stitch the fittings into the existing skinned draw, including its ink pass.
 * Keep cached originals and user-authored vertex colours/UV sets untouched. */
export function fitCostume(
  source: THREE.BufferGeometry, material: string, profile: InkProfile
): THREE.BufferGeometry {
  const cut = cuts[material];
  const index = source.getIndex();
  const attrs = source.attributes;
  if (!cut || !index || !attrs.skinWeight || !attrs.skinIndex || !attrs.color || !attrs.normal ||
      !attrs.uv || source.groups.length || Object.keys(source.morphAttributes).length ||
      Object.keys(attrs).length !== 6) return source;
  const cached = dressed.get(source);
  if (cached) return cached;

  const [waist, depth, hip, , style, scheme, pendant] = cut;
  const palette = palettes[scheme]?.map(hex => new THREE.Color(hex).toArray().map(c => Math.round(c * 255)));
  const [, x, y, , spacing] = profile;
  const unit = Math.abs(spacing) / 36.667;
  const matrix = new THREE.Matrix4().makeScale(unit, unit, unit).setPosition(x, y, 0);
  if (spacing < 0) matrix.premultiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  const pos = attrs.position;
  const point = new THREE.Vector3();
  const colors: number[] = [], indices: number[] = [], vertices: number[] = [], anchors: number[] = [];

  // All added pieces stay on the sash. Preserve the original hair and head silhouette.
  function fitSash(name: 'clasp' | 'flower' | 'pendant', dx: number, dz: number) {
    const offsetMm = new THREE.Vector3(dx, -waist, dz);
    const origin = offsetMm.clone().applyMatrix4(matrix);
    let anchor = 0;
    let min = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const d = point.fromBufferAttribute(pos, i).distanceToSquared(origin);
      if (d < min) {
        min = d;
        anchor = i;
      }
    }
    for (const part of jadeMeshes[name]) {
      const offset = vertices.length / 3;
      let rgb = part.rgb;
      if (palette) {
        if (['pearl', 'bi', 'stone'].includes(part.name)) rgb = palette[0];
        if (['leaf', 'rim', 'head', 'cap'].includes(part.name)) rgb = palette[1];
        if (['string', 'silk', 'knot'].includes(part.name)) rgb = palette[2];
        if (part.name === 'tail') rgb = palette[2].map(v => v >> 1);
      }
      for (const n of part.faces) indices.push(offset + n);
      for (let i = 0; i < part.vertices.length; i += 3) {
        point.fromArray(part.vertices, i);
        if (name === 'pendant') {
          // Offset the cord along the flare of the robe.
          if (scheme === 'pearl') point.multiplyScalar(.9);
          point.z -= point.y * .27;
          point.x -= point.y * .07;
        }
        point.add(offsetMm).applyMatrix4(matrix);
        vertices.push(point.x, point.y, point.z);
        colors.push(...rgb);
        anchors.push(anchor);
      }
    }
  }

  fitSash(style, 0, depth + 4);
  if (pendant) fitSash('pendant', scheme === 'pearl' ? -95 : 95, hip + 10);

  const fittings = new THREE.BufferGeometry();
  fittings.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  fittings.setIndex(indices);
  fittings.computeVertexNormals();

  const out = new THREE.BufferGeometry();
  const count = pos.count + anchors.length;
  for (const key of ['position', 'normal', 'skinIndex', 'skinWeight', 'color', 'uv']) {
    const attr = attrs[key];
    const size = attr.itemSize;
    const ArrayType = key === 'color' ? Uint8Array : key === 'skinIndex' ? Uint16Array : Float32Array;
    const target = new THREE.BufferAttribute(new ArrayType(count * size), size, key === 'color');
    // Compressed web models can have normalized weights or interleaved data.
    const copy = (i: number, src: number) => {
      for (let c = 0; c < size; ++c) target.setComponent(i, c, attr.getComponent(src, c));
    };
    for (let i = 0; i < pos.count; ++i) copy(i, i);
    if (key === 'color') target.array.set(colors, pos.count * 3);
    else for (const [n, anchor] of anchors.entries()) {
      const i = n + pos.count;
      if (key === 'uv') target.setXY(i, -16, 0); // Untextured pigment in the same material.
      else if (key === 'skinWeight' || key === 'skinIndex') copy(i, anchor);
      else target.copyAt(i, fittings.getAttribute(key) as THREE.BufferAttribute, n);
    }
    out.setAttribute(key, target);
  }
  out.setIndex([...index.array, ...indices.map(i => i + pos.count)]);
  out.userData = { ...source.userData, costume: material, originalCount: pos.count };
  dressed.set(source, out);
  return out;
}
