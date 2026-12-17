import * as THREE from 'three';
import { buildOceanExtensionGroup, findOceanSurface } from './NativeWaterSystem';
import { attachShoreline } from './Shoreline';
import { terrainGrid } from './TerrainGrid';

/** Continue the rim of an exported heightfield outside the playable level.
 * The first ring matches every edge vertex and UV. Control maps clamp, while
 * the tiled albedo keeps its texel density. No collider, entity or nav data.
 */
export function addTerrainBorder(root: THREE.Object3D, terrain: THREE.Mesh, parent: THREE.Group): void {
  const uv = terrain.geometry.getAttribute('uv');
  const mat = terrain.material;
  if (!uv || Array.isArray(mat) || !mat.userData.terrainTiles) return;
  const grid = terrainGrid(terrain);
  if (!grid) return;
  const { side, x0, z0, dx, dz, elevation } = grid;
  const last = side - 1;
  const ocean = findOceanSurface(root, terrain);
  if (ocean) {
    const { level, bounds, material } = ocean;
    attachShoreline(terrain, material, level, false);
    if (material.uniforms.uShoreRunout) {
      const land = new THREE.Box3().setFromObject(terrain);
      material.uniforms.uShoreRunout.value = Math.max(0, (land.max.y - level) / 0.21);
    }
    const water = buildOceanExtensionGroup(level, material, bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z);
    water.traverse(m => { m.raycast = () => {}; });
    parent.add(water);
  }
  const steps = [0, 1, 3, 6, 13, 32, 90, 260];
  const us = (uv.getX(last) - uv.getX(0)) / last;
  const ut = (uv.getX(side * last) - uv.getX(0)) / last;
  const vs = (uv.getY(last) - uv.getY(0)) / last;
  const vt = (uv.getY(side * last) - uv.getY(0)) / last;
  for (let edge = 0; edge < 4; ++edge) {
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let r = 0; r < steps.length; ++r) {
      const d = steps[r];
      for (let i = 0; i <= last; ++i) {
        const x = edge === 0 ? i : edge === 1 ? last : edge === 2 ? last - i : 0;
        const z = edge === 0 ? 0 : edge === 1 ? i : edge === 2 ? last : last - i;
        const k = z * side + x;
        const ex = d * (x * 2 / last - 1) / Math.abs(dx);
        const ez = d * (z * 2 / last - 1) / Math.abs(dz);
        const wx = x0 + (x + ex) * dx, wz = z0 + (z + ez) * dz;
        const undulation = Math.sin(wx * 0.34 + wz * 0.18) + Math.sin(wz * 0.61 - wx * 0.25);
        const drop = ocean ? 0.21 : 0.066;
        const y = elevation(k) + d * ((ocean ? 0.055 : 0.026) * undulation - drop);
        positions.push(wx, y, wz);
        uvs.push(uv.getX(k) + ex * us + ez * ut, uv.getY(k) + ex * vs + ez * vt);
        if (!r || !i) continue;
        const b = r * side + i, a = b - side;
        if (dx * dz > 0) indices.push(a - 1, a, b - 1, b - 1, a, b);
        else indices.push(a - 1, b - 1, a, b - 1, b, a);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'TerrainBackdrop';
    mesh.raycast = () => {};
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
}
