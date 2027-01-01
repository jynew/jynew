import * as THREE from 'three';
import { gunzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { isLocalModAssetPath } from '../../assets/assetResolver';
import { withBasePath } from '../../platform/basePath';
import { registerPrefabIndices, resolveAssetUrl } from '../core/AssetCache';
import { terrainGrid } from './TerrainGrid';
import { packWorldTerrain } from './WorldHeightField';

async function fetchTerrainBin(url: string): Promise<Uint16Array | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    if (response.body && typeof DecompressionStream !== 'undefined') {
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      return new Uint16Array(await new Response(stream).arrayBuffer());
    }
    const bytes = gunzipSync(new Uint8Array(await response.arrayBuffer()));
    return new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  } catch {
    return null;
  }
}

// Load in parallel with the GLB. Old asset packs and custom MODs need no
// companion file. Keep only the compressed response in the browser cache.
export async function loadWorldTerrain(glbUrl: string): Promise<Uint16Array | null> {
  if (isLocalModAssetPath(glbUrl) && /\.glb$/i.test(glbUrl)) {
    const companion = glbUrl.replace(/\.glb$/i, '.terrain-v1.bin');
    const resolved = withBasePath(await resolveAssetUrl(companion));
    const localData = await fetchTerrainBin(resolved);
    if (localData) return localData;
  }
  const worldTerrains =
    typeof __JYX3_BUILD_CONFIG__ !== 'undefined' ? __JYX3_BUILD_CONFIG__.worldTerrains : undefined;
  const normalizedRootKey = `/${glbUrl.replace(/^\.?\//, '')}`;
  const url = worldTerrains?.[glbUrl] ?? worldTerrains?.[normalizedRootKey];
  if (!url) return null;
  return fetchTerrainBin(withBasePath(url));
}

/** Decode the two longest-edge triangle trees written by scripts/worldTerrain.ts. */
export function decodeWorldTerrain(data: Uint16Array, width: number): THREE.BufferGeometry | null {
  const cells = data[0], side = cells + 1;
  if (data[1] !== width || width <= 0 || cells < 2 || cells > 4096 || (cells & (cells - 1)) ||
      data.subarray(2, 6).includes(65535) ||
      data.length < 8 || data.length > 6_000_000 || data.length % 2) return null;
  const triangles = data.length / 2 - 2;
  const indices = new Uint32Array(3 * triangles);
  const positions = new Float32Array((triangles + 2) * 3);
  const uvs = new Float32Array((triangles + 2) * 2);
  const vertices = new Map<number, number>();
  let next = 6, count = 0;

  function vertex(p: number, height: number) {
    const found = vertices.get(p);
    if (found !== undefined) return found;
    const i = vertices.size;
    vertices.set(p, i);
    const u = (p % side) / cells, v = Math.floor(p / side) / cells;
    positions[i * 3] = -u * width;
    positions[i * 3 + 1] = height * 0.001;
    positions[i * 3 + 2] = v * width;
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = 1 - v;
    return i;
  }
  function read(a: number, b: number, c: number, ia: number, ib: number, ic: number): boolean {
    if (next >= data.length) return false;
    const h = data[next++];
    if (h === 65535) {
      indices[count++] = ia;
      indices[count++] = ib;
      indices[count++] = ic;
      return true;
    }
    if (Math.abs(a - c) === 1 || Math.abs(a - c) === side) return false;
    const m = (a + b) / 2, im = vertex(m, h);
    return read(c, a, m, ic, ia, im) && read(b, c, m, ib, ic, im);
  }
  const last = side * side - 1;
  const tl = vertex(0, data[2]), tr = vertex(cells, data[3]);
  const bl = vertex(last - cells, data[4]), br = vertex(last, data[5]);
  if (!read(last, 0, cells, br, tl, tr) || !read(0, last, last - cells, tl, br, bl) ||
      next !== data.length || count !== indices.length) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions.slice(0, vertices.size * 3), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs.slice(0, vertices.size * 2), 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

// Old GLB-only installs have a 193x193 surface. Reconstruct the missing ledges
// under static buildings, preserving their authored world transforms. Use the
// same adaptive triangulation as the offline extractor, once at scene load.
function recoverLedges(
  grid: NonNullable<ReturnType<typeof terrainGrid>>, width: number, places: THREE.Object3D,
  protectedSet: Set<THREE.Object3D>, portals: readonly { x: number; z: number }[],
) {
  const cells = 1024, step = width / cells, side = cells + 1;
  const heights = new Uint16Array(side * side);
  for (let z = 0; z < side; z++) {
    for (let x = 0; x < side; x++) {
      heights[z * side + x] = Math.round(1000 * (grid.sample(-x * step, z * step) ?? 0));
    }
  }
  const box = new THREE.Box3(), size = new THREE.Vector3();
  const strength = new Uint8Array(heights.length);
  places.updateWorldMatrix(true, true);
  for (const group of places.children) {
    if (!/^\d+_/.test(group.name) || !group.visible) continue;
    for (const child of group.children) {
      if (protectedSet.has(child) || !child.visible || /^(Ruin|Flag|zhaopai|ShandongRukou)/.test(child.name)) continue;
      box.setFromObject(child, true).getSize(size);
      if (size.y < .08 || size.x > 4 || size.z > 4 || box.min.y < 4.93) continue;
      const { min, max } = box;
      for (let z = Math.max(0, Math.floor((min.z - 1) / step)); z < side && z * step < max.z + 1; z++) {
        for (let x = Math.max(0, Math.floor((-max.x - 1) / step)); x < side && -x * step > min.x - 1; x++) {
          const dx = Math.max(0, min.x + x * step, -x * step - max.x);
          const dz = Math.max(0, min.z - z * step, z * step - max.z);
          const dist = Math.hypot(dx, dz), i = z * side + x;
          const priority = Math.round((1 - dist) * 255);
          if (priority <= strength[i]) continue;
          strength[i] = priority;
          const fade = THREE.MathUtils.smoothstep(dist, step * .8, 1);
          heights[i] = Math.round(THREE.MathUtils.lerp(1000 * (min.y + .025), heights[i], fade));
        }
      }
    }
  }
  const recovered = decodeWorldTerrain(packWorldTerrain(heights, cells, width, portals), width);
  if (recovered) recovered.userData.recoveredLedges = true;
  return recovered;
}

export function detailedWorldTerrain(
  terrain: THREE.Mesh, data: Uint16Array | null, places: THREE.Object3D,
  protectedSet: Set<THREE.Object3D>, portals: readonly { x: number; z: number }[],
) {
  if (!terrain.userData.jyx2Terrain || !terrain.geometry.index || terrain.geometry.groups.length ||
      Array.isArray(terrain.material)) return null;
  const grid = terrainGrid(terrain);
  if (!grid || !terrain.matrixWorld.equals(new THREE.Matrix4()) ||
      grid.x0 !== 0 || grid.z0 !== 0 || grid.dx >= 0 ||
      Math.abs(grid.dx + grid.dz) > 0.0001) return null;
  const width = grid.dz * (grid.side - 1);
  if (width !== 480 && width !== 256) return null;
  return (data && decodeWorldTerrain(data, width)) ?? recoverLedges(grid, width, places, protectedSet, portals);
}

interface Region {
  bounds: THREE.Box3;
  start: number;
  count: number;
  drawIndices?: Uint32Array;
  children?: [Region, Region];
}

// The tree traversal above writes nearby triangles consecutively. The legacy
// grid is in scanline order. Both support consecutive ranges of indices.
function terrainRegions(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: THREE.BufferAttribute) {
  const point = new THREE.Vector3();
  function build(start: number, count: number): Region {
    const bounds = new THREE.Box3();
    if (count <= 3 * 128) {
      for (let i = start; i < start + count; i++) {
        bounds.expandByPoint(point.fromBufferAttribute(pos, index.getX(i)));
      }
      return { bounds, start, count };
    }
    const half = 3 * Math.floor(count / 6);
    const a = build(start, half), b = build(start + half, count - half);
    bounds.union(a.bounds).union(b.bounds);
    return { bounds, start, count, children: [a, b] };
  }
  return build(0, index.count);
}

function visit(region: Region, query: THREE.Frustum | THREE.Ray | THREE.Sphere, accept: (leaf: Region) => void) {
  if (!query.intersectsBox(region.bounds)) return;
  if (!region.children) return accept(region);
  visit(region.children[0], query, accept);
  visit(region.children[1], query, accept);
}

/**
 * Capture eligibility before all terrain is protected from static batching.
 * Delay changing draw ranges until height fields, borders and collision data
 * have finished reading the full surface. Existing world patches and custom
 * meshes with their own draw/pick behaviour must keep those handlers.
 */
export function prepareTerrainCulling(
  root: THREE.Object3D, terrains: readonly THREE.Mesh[], protectedNodes: ReadonlySet<THREE.Object3D>,
  staticTerrainRange = false,
): (() => void) | undefined {
  const eligible = terrains.filter(mesh => {
    const g = mesh.geometry;
    return mesh.userData.jyx2Terrain && !protectedNodes.has(mesh) && !mesh.castShadow &&
      !mesh.morphTargetInfluences && !(mesh as THREE.SkinnedMesh).isSkinnedMesh &&
      !(mesh as THREE.InstancedMesh).isInstancedMesh &&
      mesh.onBeforeRender === THREE.Object3D.prototype.onBeforeRender &&
      mesh.raycast === THREE.Mesh.prototype.raycast &&
      !!g.index && g.index.count >= 3 * 256 && !g.userData._sharedCachedAsset &&
      !g.groups.length && g.drawRange.start === 0 && g.drawRange.count >= g.index.count;
  });
  if (!eligible.length) return;
  // GLTFLoader may share a geometry across several nodes, including non-terrain
  // meshes. Such a geometry cannot carry one shared camera-dependent index.
  const owners = new Map(eligible.map(m => [m.geometry, 0]));
  root.traverse(obj => {
    const g = (obj as THREE.Mesh).geometry;
    const count = owners.get(g);
    if (count !== undefined) owners.set(g, count + 1);
  });
  return () => {
    for (const mesh of eligible) {
      if (owners.get(mesh.geometry) === 1 && mesh.raycast === THREE.Mesh.prototype.raycast) {
        const { geometry } = mesh;
        const pos = geometry.getAttribute('position');
        if (!pos || !geometry.index || Array.isArray(mesh.material)) continue;
        const tiles = groupGridCells(geometry.index, pos.count);
        if (tiles) bindTerrainRegions(mesh, tiles.indices, tiles.faceStarts, staticTerrainRange);
      }
    }
  };
}

// Exported grids use two triangles per cell, in row order. Store each 8x8
// block contiguously so a leaf does not span half the map. Triangle bounds
// come from the actual (possibly quantised) vertices, never a fitted plane.
// Keep a small reverse lookup for the original faceIndex returned to pickers.
const BLOCK = 8;
const FACES_PER_RUN = BLOCK * 2;
function groupGridCells(source: THREE.BufferAttribute, vertices: number) {
  const cells = Math.sqrt(vertices) - 1;
  if (!Number.isInteger(cells) || cells % BLOCK || source.count !== cells * cells * 6) return;
  const indices = source.clone();
  const faceStarts = new Uint32Array(source.count / (FACES_PER_RUN * 3));
  let row = 0;
  for (let z = 0; z < cells; z += BLOCK) {
    for (let x = 0; x < cells; x += BLOCK) {
      for (let y = z; y < z + BLOCK; ++y) {
        const start = (y * cells + x) * 6;
        indices.array.set(source.array.subarray(start, start + BLOCK * 6), row * BLOCK * 6);
        faceStarts[row++] = start / 3;
      }
    }
  }
  return { indices, faceStarts };
}

export type TakeTerrainPatch = (area: THREE.Sphere) => number[];

/**
 * Keep a single terrain draw. Only update its visible index ranges when
 * crossing region boundaries. Picking always uses the complete CPU surface,
 * including off-camera destinations, independently of the last rendered view.
 */
export function tileWorldTerrain(
  terrain: THREE.Mesh, detailed: THREE.BufferGeometry | null,
): TakeTerrainPatch | undefined {
  const geometry = detailed ?? terrain.geometry;
  const index = geometry.index, pos = geometry.getAttribute('position');
  if (!index || !pos || geometry.groups.length || Array.isArray(terrain.material) ||
      (!detailed && (!terrain.userData.jyx2Terrain || !terrainGrid(terrain)))) return;
  if (detailed) {
    terrain.userData.isWorldRelief = true;
    detailed.computeVertexNormals();
    if (!terrain.geometry.userData._sharedCachedAsset) terrain.geometry.dispose();
    terrain.geometry = detailed;
  }
  return bindTerrainRegions(terrain, index);
}

function bindTerrainRegions(
  terrain: THREE.Mesh, index: THREE.BufferAttribute, faceStarts?: Uint32Array, staticRange = false,
): TakeTerrainPatch {
  const geometry = terrain.geometry;
  const pos = geometry.getAttribute('position');
  const root = terrainRegions(pos, index);
  geometry.boundingBox = root.bounds;
  geometry.boundingSphere = root.bounds.getBoundingSphere(new THREE.Sphere());

  const pickGeometry = new THREE.BufferGeometry();
  pickGeometry.attributes = geometry.attributes;
  pickGeometry.setIndex(index);
  pickGeometry.boundingBox = geometry.boundingBox;
  pickGeometry.boundingSphere = geometry.boundingSphere;
  registerPrefabIndices(geometry, geometry.index!);
  const pick = new THREE.Mesh(pickGeometry, terrain.material);
  const inverse = new THREE.Matrix4(), ray = new THREE.Ray();
  terrain.raycast = (caster, hits) => {
    const start = hits.length;
    ray.copy(caster.ray).applyMatrix4(inverse.copy(terrain.matrixWorld).invert());
    pick.matrixWorld.copy(terrain.matrixWorld);
    visit(root, ray, leaf => {
      pickGeometry.setDrawRange(leaf.start, leaf.count);
      pick.raycast(caster, hits);
    });
    for (let i = start; i < hits.length; i++) {
      const hit = hits[i];
      hit.object = terrain;
      if (faceStarts && hit.faceIndex != null) {
        const face = hit.faceIndex;
        hit.faceIndex = faceStarts[Math.floor(face / FACES_PER_RUN)] + face % FACES_PER_RUN;
      }
    }
  };

  // The regular grids are ordered by tile. Integrated Radeon D3D11 drivers
  // can stall on dynamic element uploads after the camera has been idle.
  // There, keep the index immutable and draw the span from the first to the
  // last visible tile. This costs some extra clipped triangles, not an upload.
  const visible = staticRange ? index : index.clone().setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(visible);
  geometry.setDrawRange(0, 0);
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4();
  const previous: Region[] = [], next: Region[] = [];
  let cursor = 0;
  terrain.onBeforeRender = (_renderer, _scene, camera) => {
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(terrain.matrixWorld);
    frustum.setFromProjectionMatrix(matrix);
    next.length = 0;
    visit(root, frustum, leaf => next.push(leaf));
    if (staticRange) {
      // visit() traverses the two halves in increasing index order.
      const first = next[0], last = next[next.length - 1];
      if (first) geometry.setDrawRange(first.start, last.start + last.count - first.start);
      else geometry.setDrawRange(0, 0);
      return;
    }
    if (next.length === previous.length && next.every((leaf, i) => previous[i] === leaf)) return;
    previous.length = 0;
    // Keep recent draws in disjoint ranges of the existing index buffer.
    // Rewriting offset zero on every change can block on the previous GPU
    // frame. Wrap as needed, without allocating additional world-sized buffers.
    let count = 0;
    for (const leaf of next) count += leaf.drawIndices?.length ?? leaf.count;
    if (cursor + count > visible.count) cursor = 0;
    const start = cursor;
    for (const leaf of next) {
      previous.push(leaf);
      const indices = leaf.drawIndices ?? index.array.subarray(leaf.start, leaf.start + leaf.count);
      visible.array.set(indices, cursor);
      cursor += indices.length;
    }
    geometry.setDrawRange(start, count);
    visible.clearUpdateRanges();
    if (count) {
      visible.addUpdateRange(start, count);
      visible.needsUpdate = true;
    }
  };

  // Transfer only the triangles needed for a recessed cave to a local mesh.
  // Both surfaces meet at the original edges. The CPU index stays untouched.
  return area => {
    const taken: number[] = [];
    const triangle = new THREE.Triangle(), closest = new THREE.Vector3();
    visit(root, area, leaf => {
      const ids = leaf.drawIndices ?? index.array.subarray(leaf.start, leaf.start + leaf.count);
      const keep: number[] = [];
      for (let i = 0; i < ids.length; i += 3) {
        const a = ids[i], b = ids[i + 1], c = ids[i + 2];
        triangle.setFromAttributeAndIndices(pos, a, b, c);
        triangle.closestPointToPoint(area.center, closest);
        (area.containsPoint(closest) ? taken : keep).push(a, b, c);
      }
      if (keep.length !== ids.length) leaf.drawIndices = new Uint32Array(keep);
    });
    previous.length = 0;
    return taken;
  };
}
