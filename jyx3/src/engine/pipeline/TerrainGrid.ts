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

export interface TerrainHeightField {
  texture: THREE.DataTexture;
  rect: THREE.Vector4;
  base: THREE.Vector2;
  dispose(): void;
}

/**
 * Packs a regular terrain height grid into a single-channel half-float DataTexture
 * so GPU particle/decal shaders can sample exact ground elevations with zero raycasts.
 */
export function buildTerrainHeightField(terrain: THREE.Mesh | null | undefined): TerrainHeightField | null {
  if (!terrain) return null;
  const grid = terrainGrid(terrain);
  if (!grid) return null;
  const { side, count, x0, z0, dx, dz, elevation } = grid;
  const minX = Math.min(x0, x0 + (side - 1) * dx);
  const maxX = Math.max(x0, x0 + (side - 1) * dx);
  const minZ = Math.min(z0, z0 + (side - 1) * dz);
  const maxZ = Math.max(z0, z0 + (side - 1) * dz);
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  if (!(spanX > 0.001 && spanZ > 0.001)) return null;

  let minY = Infinity;
  for (let i = 0; i < count; i++) {
    const y = elevation(i);
    if (y < minY) minY = y;
  }
  const baseY = Number.isFinite(minY) ? minY : 0;
  const flipX = dx < 0;
  const flipZ = dz < 0;
  const data = new Uint16Array(count);
  for (let iz = 0; iz < side; iz++) {
    const dstZ = flipZ ? side - 1 - iz : iz;
    for (let ix = 0; ix < side; ix++) {
      const dstX = flipX ? side - 1 - ix : ix;
      const h = elevation(ix + side * iz) - baseY;
      data[dstX + side * dstZ] = THREE.DataUtils.toHalfFloat(h);
    }
  }
  const texture = new THREE.DataTexture(data, side, side, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const rect = new THREE.Vector4(minX, minZ, 1 / spanX, 1 / spanZ);
  const base = new THREE.Vector2(baseY, 0.5 / side);
  return {
    texture,
    rect,
    base,
    dispose() {
      texture.dispose();
    },
  };
}
