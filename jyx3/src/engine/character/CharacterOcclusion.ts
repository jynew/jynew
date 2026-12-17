import * as THREE from 'three';
import type { InkProfile } from './inkProfiles';

const shaded = new WeakSet<THREE.BufferGeometry>();

/**
 * Approximate short-range ambient occlusion once per shared character mesh.
 * A small depth grid per direction is enough for collars, cuffs and sashes.
 * The tint follows the vertices through animation and costs no texture fetch.
 */
export function shadeCloth(geo: THREE.BufferGeometry, profile: InkProfile): boolean {
  if (shaded.has(geo)) return true;
  const pos = geo.getAttribute('position'), normal = geo.getAttribute('normal');
  const index = geo.getIndex();
  if (!pos || !normal || !index || geo.hasAttribute('color')) return false;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const sphere = geo.boundingSphere!;
  if (!(sphere.radius > 1e-6)) return false;

  const count = pos.count, samples = 24, size = 56;
  const scale = (size - 3) * 0.5 / sphere.radius;
  const xyz = new Float32Array(count * 3), projected = new Int32Array(count);
  const map = new Float32Array(size * size);
  const blocked = new Float32Array(count), front = new Float32Array(count);
  const z = new Float32Array(count), weight = new Float32Array(count);
  const tangent = new THREE.Vector3(), bitangent = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    xyz[3 * i] = (pos.getX(i) - sphere.center.x) * scale;
    xyz[3 * i + 1] = (pos.getY(i) - sphere.center.y) * scale;
    xyz[3 * i + 2] = (pos.getZ(i) - sphere.center.z) * scale;
  }

  for (let s = 0; s < samples; s++) {
    // Fibonacci sphere. Reuse the depth grid for all directions.
    const h = (s + 0.5) * 2 / samples - 1, r = Math.sqrt(1 - h * h);
    const angle = s * 2.39996323;
    dir.set(Math.cos(angle) * r, h, Math.sin(angle) * r);
    tangent.set(-dir.z, 0, dir.x).normalize();
    bitangent.crossVectors(dir, tangent);
    map.fill(-Infinity);
    for (let i = 0; i < count; i++) {
      const x = xyz[3 * i], y = xyz[3 * i + 1], d = xyz[3 * i + 2];
      const u = Math.floor(size / 2 + x * tangent.x + d * tangent.z);
      const v = Math.floor(size / 2 + x * bitangent.x + y * bitangent.y + d * bitangent.z);
      const k = projected[i] = u + v * size;
      z[i] = x * dir.x + y * dir.y + d * dir.z;
      map[k] = Math.max(map[k], z[i]);
      weight[i] = Math.max(0, normal.getX(i) * dir.x + normal.getY(i) * dir.y + normal.getZ(i) * dir.z);
    }
    for (let i = 0; i < count; i++) {
      if (weight[i] === 0) continue;
      front[i] += weight[i];
      const depth = map[projected[i]] - z[i];
      if (depth > 0.41 && depth < 12) {
        blocked[i] += weight[i] * Math.min(1, (depth - 0.41) * 2) * (1 - depth / 12);
      }
    }
  }

  // Smooth across adjacent triangles. Ease off near the face so hats do not
  // obscure the eyes, including on the low setting without shadow maps.
  const smooth = new Float32Array(count);
  const degrees = new Uint16Array(count);
  for (let i = 0; i < count; i++) blocked[i] /= front[i] || 1;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const avg = (blocked[a] + blocked[b] + blocked[c]) / 3;
    smooth[a] += avg; smooth[b] += avg; smooth[c] += avg;
    degrees[a]++; degrees[b]++; degrees[c]++;
  }
  const rgb = new Uint8Array(count * 3);
  const [, , eyeHeight, , spacing, distance] = profile;
  for (let i = 0; i < count; i++) {
    const height = spacing < 0 ? pos.getZ(i) : pos.getY(i);
    const cloth = THREE.MathUtils.smoothstep((eyeHeight - height) / distance, 1.4, 2.3);
    const shade = blocked[i] * 0.3 + smooth[i] / (degrees[i] || 1) * 0.7;
    const occlusion = THREE.MathUtils.clamp(shade - 0.04, 0, 0.4) * (0.1 + 0.9 * cloth);
    rgb[3 * i] = 255 - 255 * occlusion;
    rgb[3 * i + 1] = 255 - 242 * occlusion;
    rgb[3 * i + 2] = 255 - 198 * occlusion;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3, true));
  shaded.add(geo);
  return true;
}
