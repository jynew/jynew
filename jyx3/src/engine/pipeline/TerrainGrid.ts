import * as THREE from 'three';

/** World-space view of the axis-aligned height grid exported by the scene
 * pipeline. Unordered, rotated or arbitrary MOD geometry has no such view. */
export function terrainGrid(terrain: THREE.Mesh) {
  const pos = terrain.geometry.getAttribute('position');
  if (!pos) return null;
  const side = Math.sqrt(pos.count);
  if (!Number.isInteger(side) || side < 3 || side > 1025) return null;
  terrain.updateWorldMatrix(true, false);
  const m = terrain.matrixWorld.elements;
  if ([1, 2, 4, 6, 8, 9].some(i => Math.abs(m[i]) > 0.0001)) return null;
  const x = pos.getX(0), z = pos.getZ(0);
  const sx = (pos.getX(side - 1) - x) / (side - 1);
  const sz = (pos.getZ(pos.count - 1) - z) / (side - 1);
  const x0 = x * m[0] + m[12], z0 = z * m[10] + m[14];
  const dx = sx * m[0], dz = sz * m[10], dy = m[5], oy = m[13];
  if (Math.abs(dx * dz * dy) < 1e-7 || !Number.isFinite(x0 + z0 + dx + dz + dy + oy)) return null;
  for (let i = 0; i < pos.count; i++) {
    if (!(Math.abs(x + (i % side) * sx - pos.getX(i)) <= 0.002 &&
          Math.abs(z + Math.floor(i / side) * sz - pos.getZ(i)) <= 0.002 &&
          Number.isFinite(pos.getY(i)))) return null;
  }
  const elevation = (i: number) => pos.getY(i) * dy + oy;
  const sample = (wx: number, wz: number) => {
    const u = (wx - x0) / dx, v = (wz - z0) / dz;
    if (u < 0 || v < 0 || u > side - 1 || v > side - 1) return null;
    const ix = Math.min(side - 2, Math.floor(u)), iz = Math.min(side - 2, Math.floor(v));
    const i = ix + side * iz;
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(elevation(i), elevation(i + 1), u - ix),
      THREE.MathUtils.lerp(elevation(i + side), elevation(i + side + 1), u - ix),
      v - iz,
    );
  };
  return { side, count: pos.count, x0, z0, dx, dz, dy, elevation, sample };
}
