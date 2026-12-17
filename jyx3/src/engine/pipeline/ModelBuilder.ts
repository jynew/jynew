import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Only share the finite set of default shapes. Custom colours are baked
// into the vertices and are owned by the scene that requested them.
const defaults = new Map<string, THREE.BufferGeometry>();

export function propGeometry(
  name: string, tint: number | undefined, build: (builder: ModelBuilder) => void
) {
  const cached = tint === undefined && defaults.get(name);
  if (cached) return cached;
  const builder = new ModelBuilder();
  build(builder);
  const geometry = builder.finish();
  if (tint === undefined) {
    geometry.userData._sharedCachedAsset = true;
    defaults.set(name, geometry);
  }
  return geometry;
}

/** Bake small, solid-colour pieces into one vertex-coloured mesh per moving
 * joint. Pieces are local to the builder, never loaded from the asset cache. */
export class ModelBuilder {
  private pieces: THREE.BufferGeometry[] = [];
  private faces: number[] = [];
  private pigments: number[] = [];
  private tint = new THREE.Color();

  face(color: number, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d?: THREE.Vector3): void {
    const { r, g, b: blue } = this.tint.setHex(color);
    for (const point of d ? [a, b, c, a, c, d] : [a, b, c]) {
      this.faces.push(point.x, point.y, point.z);
      this.pigments.push(r, g, blue);
    }
  }

  part(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number): void {
    const geo = shape.index ? shape.toNonIndexed() : shape;
    if (shape !== geo) shape.dispose();
    geo.deleteAttribute('uv');
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.translate(x, y, z);
    const count = geo.attributes.position.count;
    const rgb = new Float32Array(count * 3);
    const tint = new THREE.Color(color);
    for (let i = 0; i < count; i++) tint.toArray(rgb, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.pieces.push(geo);
  }

  oval(color: number, x: number, y: number, z: number, w: number, h: number, d: number): void {
    this.part(new THREE.SphereGeometry(1, 10, 6).scale(w, h, d), color, x, y, z);
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0): void {
    this.part(new THREE.BoxGeometry(w, h, d).rotateZ(roll), color, x, y, z);
  }

  tube(color: number, y: number, top: number, bottom: number, h: number, depth = 1): void {
    this.part(new THREE.CylinderGeometry(top, bottom, h, 12).scale(1, 1, depth), color, 0, y, 0);
  }

  rod(color: number, from: THREE.Vector3, to: THREE.Vector3, start: number, end = start, sides = 6): void {
    const v = to.clone().sub(from);
    const geo = new THREE.CylinderGeometry(end, start, v.length(), sides);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()));
    this.part(geo, color, (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  }

  finish(): THREE.BufferGeometry {
    if (this.faces.length) {
      const faces = new THREE.BufferGeometry();
      faces.setAttribute('position', new THREE.Float32BufferAttribute(this.faces, 3));
      faces.setAttribute('color', new THREE.Float32BufferAttribute(this.pigments, 3));
      faces.computeVertexNormals();
      this.pieces.push(faces);
      this.faces = [];
      this.pigments = [];
    }
    const geo = mergeGeometries(this.pieces, false);
    for (const part of this.pieces) part.dispose();
    this.pieces.length = 0;
    return geo;
  }
}
