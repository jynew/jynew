import * as THREE from 'three';
import type { Jyx2WeatherBlocker } from '../core/types';
import { isFoliageLeafMaterial } from './NativeMaterialSystem';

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
  /** Optional O(1) CPU surface elevation lookup (returns null outside bounds or on empty cells). */
  sampleHeight?: (wx: number, wz: number) => number | null;
  /** Optional O(1) CPU weather-shelter lookup (`0` = outdoor, `1` = under an invisible roof weather blocker). */
  sampleShelter?: (wx: number, wz: number) => number;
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
    sampleHeight: (wx, wz) => grid.sample(wx, wz),
    dispose() {
      texture.dispose();
    },
  };
}

export interface SceneSurfaceHeightFieldOptions {
  /** Primary terrain mesh (skipped during triangle rasterization when `baseTerrainGrid` is supplied). */
  terrainMesh?: THREE.Mesh | null;
  /** Pre-captured regular height grid (captured before adaptive terrain simplification). */
  baseTerrainGrid?: ReturnType<typeof terrainGrid>;
  /** Output grid resolution (defaults to 384 for world maps, 256 otherwise). */
  resolution?: number;
  isWorldMap?: boolean;
  /** Invisible overhead roof volumes that block rain/snow/hail & ground decals indoors. */
  weatherBlockers?: Jyx2WeatherBlocker[] | null;
}

const EXCLUDED_SURFACE_NAME_RE =
  /^(?:TerrainBackdrop|NativeTerrainSkirt|NativeMeadowGrass|NativeSkyDome|HorizonOcean|AtmosphereParticles|WeatherGroundDecals|BigMapLabel_|ShanshuiMountainRing_|BatchedBillboardTrees_)/i;
const EXCLUDED_VEG_NAME_RE =
  /^(?:tree|bush|flower|grass|bamboo|palm|leaf|b[1-4]_(?:meihua|songshu|bush|leaf|grass)|wmg_tree|backgroundtree|peach)/i;
const EXCLUDED_CONV_TYPES = new Set([
  'grass',
  'billboard',
  'lightbeam',
  'ghost',
  'additive',
  'character',
  'shadows_only',
]);

function hasExcludedAncestor(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (
      cur.name === 'NPC' ||
      /^GasWalls\d*$/i.test(cur.name) ||
      cur.name === 'NativeOceanHorizonExtension' ||
      cur.userData?.entityKind === 'npc' ||
      cur.userData?.entityKind === 'chest' ||
      cur.userData?.entityKind === 'portal' ||
      cur.userData?.entityKind === 'trigger' ||
      cur.userData?.entityKind === 'waypoint' ||
      cur.userData?.jyx3EntityRef?.kind === 'npc' ||
      cur.userData?.jyx3EntityRef?.kind === 'chest' ||
      cur.userData?.isJyx2Outline ||
      cur.userData?.isJyx2GhostDepth ||
      cur.userData?.isJyx2Ghost ||
      cur.userData?.isShadowsOnly ||
      cur.userData?.isJyx2Lightbeam ||
      cur.userData?.isLandscapeDetail ||
      cur.userData?.isInteractProxy ||
      cur.userData?.isTerrainBorder ||
      cur.userData?.isJyx2Sky
    ) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

function isMaterialSolidForSnow(mat: THREE.Material | undefined): boolean {
  if (!mat) return true;
  const ud = mat.userData as { jyx2Converted?: string } | undefined;
  const conv = ud?.jyx2Converted;
  if (conv && EXCLUDED_CONV_TYPES.has(conv)) return false;
  if (mat.name === 'xxx5' && mat instanceof THREE.MeshBasicMaterial) return false;
  // RockFooting sets transparent=true with depthWrite=true and opacity=1, so only drop genuinely translucent materials.
  if (mat.transparent && (!mat.depthWrite || mat.opacity < 0.5)) return false;
  if (conv === 'leaf' && isFoliageLeafMaterial(mat.name || '')) return false;
  return true;
}

function isEligibleSurfaceMesh(
  obj: THREE.Object3D,
  skipTerrain: THREE.Mesh | null
): obj is THREE.Mesh {
  const m = obj as THREE.Mesh & { isSkinnedMesh?: boolean };
  // The static batch already contains this surface. Its source parent must
  // stay visible for live children but must not enter the height bake twice.
  if (!m.isMesh || m.isSkinnedMesh || m.userData._jyx3BatchedParentMask !== undefined) return false;
  if (skipTerrain && m === skipTerrain) return false;
  if (EXCLUDED_SURFACE_NAME_RE.test(m.name) || EXCLUDED_VEG_NAME_RE.test(m.name)) return false;
  if (hasExcludedAncestor(m)) return false;
  const geo = m.geometry;
  if (!geo || !geo.getAttribute('position')) return false;
  const mats = Array.isArray(m.material) ? m.material : [m.material];
  if (mats.length === 1) return isMaterialSolidForSnow(mats[0]);
  return mats.some((mat) => isMaterialSolidForSnow(mat));
}

function rasterizeTriangleMaxY(
  heights: Float32Array,
  side: number,
  minX: number,
  minZ: number,
  invStepX: number,
  invStepZ: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): void {
  const gx0 = (ax - minX) * invStepX;
  const gz0 = (az - minZ) * invStepZ;
  const gx1 = (bx - minX) * invStepX;
  const gz1 = (bz - minZ) * invStepZ;
  const gx2 = (cx - minX) * invStepX;
  const gz2 = (cz - minZ) * invStepZ;

  const area = (gx1 - gx0) * (gz2 - gz0) - (gx2 - gx0) * (gz1 - gz0);
  if (Math.abs(area) < 1e-6) return;

  // Only texel centres are sampled. Keep the barycentric tolerance below
  // (two weights may be -1e-4) while rejecting subpixel triangles up front.
  const left = Math.min(gx0, gx1, gx2), right = Math.max(gx0, gx1, gx2);
  const padX = (right - left) * 0.0002 + 1e-7;
  const iMinX = Math.max(0, Math.ceil(left - 0.5 - padX));
  const iMaxX = Math.min(side - 1, Math.floor(right - 0.5 + padX));
  if (iMinX > iMaxX) return;
  const top = Math.min(gz0, gz1, gz2), bottom = Math.max(gz0, gz1, gz2);
  const padZ = (bottom - top) * 0.0002 + 1e-7;
  const iMinZ = Math.max(0, Math.ceil(top - 0.5 - padZ));
  const iMaxZ = Math.min(side - 1, Math.floor(bottom - 0.5 + padZ));
  if (iMinZ > iMaxZ) return;

  const invArea = 1 / area;
  const e1x = gx2 - gx0;
  const e1z = gz2 - gz0;
  const e2x = gx1 - gx0;
  const e2z = gz1 - gz0;
  const dy1 = by - ay;
  const dy2 = cy - ay;

  for (let iz = iMinZ; iz <= iMaxZ; iz++) {
    // Match GLSL textureLod texel center convention: u = (ix + 0.5) / side.
    const pz = iz + 0.5;
    const dz0 = pz - gz0;
    const rowOff = iz * side;
    for (let ix = iMinX; ix <= iMaxX; ix++) {
      const px = ix + 0.5;
      const dx0 = px - gx0;
      const w1 = (dx0 * e1z - dz0 * e1x) * invArea;
      if (w1 < -1e-4) continue;
      const w2 = (e2x * dz0 - e2z * dx0) * invArea;
      if (w2 < -1e-4 || w1 + w2 > 1.0001) continue;
      const y = ay + w1 * dy1 + w2 * dy2;
      const idx = rowOff + ix;
      if (y > heights[idx]) heights[idx] = y;
    }
  }
}

/**
 * CPU 2D Max-Y triangle rasterization of a scene's static solid geometry (terrain + rocks + cliffs
 * + buildings + roofs + static batches) into a HalfFloat DataTexture matching GLSL `uGroundHeights`.
 * Runs once per scene load in ~5–20ms with zero runtime frame cost and no WebGL dependency.
 */
function* rasterizeSceneSurface(root: THREE.Object3D, opts: SceneSurfaceHeightFieldOptions) {
  root.updateMatrixWorld(true);
  const side = Math.max(8, Math.min(512, Math.trunc(opts.resolution ?? (opts.isWorldMap ? 384 : 256))));
  const baseGrid = opts.baseTerrainGrid ?? null;
  const skipTerrain = baseGrid && opts.terrainMesh ? opts.terrainMesh : null;

  const meshes: THREE.Mesh[] = [];
  root.traverseVisible((obj) => {
    if (isEligibleSurfaceMesh(obj, skipTerrain)) {
      meshes.push(obj);
    }
  });

  if (!baseGrid && meshes.length === 0) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  if (baseGrid) {
    minX = Math.min(baseGrid.x0, baseGrid.x0 + (baseGrid.side - 1) * baseGrid.dx);
    maxX = Math.max(baseGrid.x0, baseGrid.x0 + (baseGrid.side - 1) * baseGrid.dx);
    minZ = Math.min(baseGrid.z0, baseGrid.z0 + (baseGrid.side - 1) * baseGrid.dz);
    maxZ = Math.max(baseGrid.z0, baseGrid.z0 + (baseGrid.side - 1) * baseGrid.dz);
  } else {
    const box = new THREE.Box3();
    for (const m of meshes) {
      box.expandByObject(m);
    }
    if (box.isEmpty()) return null;
    minX = box.min.x;
    maxX = box.max.x;
    minZ = box.min.z;
    maxZ = box.max.z;
  }

  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  if (!(spanX > 0.001 && spanZ > 0.001) || !Number.isFinite(spanX + spanZ)) return null;

  const count = side * side;
  const heights = new Float32Array(count);
  heights.fill(-Infinity);

  const stepX = spanX / side;
  const stepZ = spanZ / side;
  const invStepX = side / spanX;
  const invStepZ = side / spanZ;

  if (baseGrid) {
    for (let iz = 0; iz < side; iz++) {
      if (iz && iz % 64 === 0) yield;
      const wz = minZ + (iz + 0.5) * stepZ;
      const rowOff = iz * side;
      for (let ix = 0; ix < side; ix++) {
        const wx = minX + (ix + 0.5) * stepX;
        const h = baseGrid.sample(wx, wz);
        if (h !== null && Number.isFinite(h)) {
          heights[rowOff + ix] = h;
        }
      }
    }
  }

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const instMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();

  let indicesProcessed = 0;
  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const posAttr = geo.getAttribute('position');
    if (!posAttr) continue;
    const index = geo.getIndex();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups =
      geo.groups && geo.groups.length > 0 && mats.length > 1
        ? geo.groups
        : [{ start: 0, count: index ? index.count : posAttr.count, materialIndex: 0 }];

    const isInstanced = (mesh as THREE.InstancedMesh).isInstancedMesh === true;
    const instMesh = isInstanced ? (mesh as THREE.InstancedMesh) : null;
    const instanceCount = instMesh ? instMesh.count : 1;

    for (let instIdx = 0; instIdx < instanceCount; instIdx++) {
      if (instMesh) {
        instMesh.getMatrixAt(instIdx, instMat);
        worldMat.multiplyMatrices(mesh.matrixWorld, instMat);
      } else {
        worldMat.copy(mesh.matrixWorld);
      }
      const me = worldMat.elements;
      const xf = (x: number, y: number, z: number, out: THREE.Vector3) => {
        out.set(
          me[0] * x + me[4] * y + me[8] * z + me[12],
          me[1] * x + me[5] * y + me[9] * z + me[13],
          me[2] * x + me[6] * y + me[10] * z + me[14]
        );
      };

      for (const grp of groups) {
        const mat = mats[grp.materialIndex ?? 0];
        if (!isMaterialSolidForSnow(mat)) continue;
        const start = grp.start;
        const end = Math.min(start + grp.count, index ? index.count : posAttr.count);
        indicesProcessed += end - start;
        if (indicesProcessed >= 24_576) {
          indicesProcessed = 0;
          yield;
        }
        for (let k = start; k + 2 < end; k += 3) {
          const ia = index ? index.getX(k) : k;
          const ib = index ? index.getX(k + 1) : k + 1;
          const ic = index ? index.getX(k + 2) : k + 2;
          xf(posAttr.getX(ia), posAttr.getY(ia), posAttr.getZ(ia), vA);
          xf(posAttr.getX(ib), posAttr.getY(ib), posAttr.getZ(ib), vB);
          xf(posAttr.getX(ic), posAttr.getY(ic), posAttr.getZ(ic), vC);
          if (
            !Number.isFinite(vA.x + vA.y + vA.z + vB.x + vB.y + vB.z + vC.x + vC.y + vC.z)
          ) {
            continue;
          }
          rasterizeTriangleMaxY(
            heights,
            side,
            minX,
            minZ,
            invStepX,
            invStepZ,
            vA.x,
            vA.y,
            vA.z,
            vB.x,
            vB.y,
            vB.z,
            vC.x,
            vC.y,
            vC.z
          );
        }
      }
    }
  }

  let minValidY = Infinity;
  for (let i = 0; i < count; i++) {
    const h = heights[i];
    if (Number.isFinite(h) && h < minValidY) minValidY = h;
  }
  if (!Number.isFinite(minValidY)) return null;

  const blockers = opts.weatherBlockers ?? [];
  const hasBlockers = blockers.length > 0;
  let shelter: Uint8Array | null = null;
  if (hasBlockers) {
    shelter = new Uint8Array(count);
    for (const b of blockers) {
      if (!b || !Array.isArray(b.center) || b.center.length < 3) continue;
      const cx = b.center[0];
      const cz = b.center[2];
      if (!Number.isFinite(cx + cz)) continue;
      if (b.shape === 'sphere') {
        const rx = Math.max(0.05, Number(b.radiusX ?? b.radius ?? 0));
        const rz = Math.max(0.05, Number(b.radiusZ ?? b.radius ?? rx));
        if (!(rx > 0 && rz > 0)) continue;
        const iMinX = Math.max(0, Math.floor((cx - rx - minX) * invStepX));
        const iMaxX = Math.min(side - 1, Math.floor((cx + rx - minX) * invStepX));
        const iMinZ = Math.max(0, Math.floor((cz - rz - minZ) * invStepZ));
        const iMaxZ = Math.min(side - 1, Math.floor((cz + rz - minZ) * invStepZ));
        if (iMinX > iMaxX || iMinZ > iMaxZ) continue;
        const invRx2 = 1 / (rx * rx);
        const invRz2 = 1 / (rz * rz);
        for (let iz = iMinZ; iz <= iMaxZ; iz++) {
          const dz = minZ + (iz + 0.5) * stepZ - cz;
          const dzTerm = dz * dz * invRz2;
          if (dzTerm > 1.0001) continue;
          const rowOff = iz * side;
          for (let ix = iMinX; ix <= iMaxX; ix++) {
            const dx = minX + (ix + 0.5) * stepX - cx;
            if (dx * dx * invRx2 + dzTerm <= 1.0001) {
              shelter[rowOff + ix] = 1;
            }
          }
        }
      } else {
        const he = b.halfExtents;
        if (!he || he.length < 3) continue;
        const hx = Math.max(0.05, Math.abs(he[0]));
        const hz = Math.max(0.05, Math.abs(he[2]));
        let ax0 = b.axisX?.[0] ?? 1;
        let ax1 = b.axisX?.[1] ?? 0;
        const axLen = Math.hypot(ax0, ax1);
        if (axLen > 1e-4) {
          ax0 /= axLen;
          ax1 /= axLen;
        } else {
          ax0 = 1;
          ax1 = 0;
        }
        let az0 = b.axisZ?.[0] ?? -ax1;
        let az1 = b.axisZ?.[1] ?? ax0;
        const azLen = Math.hypot(az0, az1);
        if (azLen > 1e-4) {
          az0 /= azLen;
          az1 /= azLen;
        } else {
          az0 = -ax1;
          az1 = ax0;
        }
        const boundX = Math.abs(ax0) * hx + Math.abs(az0) * hz;
        const boundZ = Math.abs(ax1) * hx + Math.abs(az1) * hz;
        const iMinX = Math.max(0, Math.floor((cx - boundX - minX) * invStepX));
        const iMaxX = Math.min(side - 1, Math.floor((cx + boundX - minX) * invStepX));
        const iMinZ = Math.max(0, Math.floor((cz - boundZ - minZ) * invStepZ));
        const iMaxZ = Math.min(side - 1, Math.floor((cz + boundZ - minZ) * invStepZ));
        if (iMinX > iMaxX || iMinZ > iMaxZ) continue;
        // Pad half a texel so adjacent roof boxes never leave a 1-texel seam between tiles.
        const padX = Math.max(stepX, stepZ) * 0.35;
        const padZ = padX;
        for (let iz = iMinZ; iz <= iMaxZ; iz++) {
          const dz = minZ + (iz + 0.5) * stepZ - cz;
          const rowOff = iz * side;
          for (let ix = iMinX; ix <= iMaxX; ix++) {
            const dx = minX + (ix + 0.5) * stepX - cx;
            const lx = dx * ax0 + dz * ax1;
            const lz = dx * az0 + dz * az1;
            if (Math.abs(lx) <= hx + padX && Math.abs(lz) <= hz + padZ) {
              shelter[rowOff + ix] = 1;
            }
          }
        }
      }
    }
  }

  return { side, minX, minZ, spanX, spanZ, heights, minValidY, shelter };
}

function finishSurface(steps: ReturnType<typeof rasterizeSceneSurface>) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

type SurfaceSamples = NonNullable<ReturnType<typeof finishSurface>>;

/** A few CPU grids only, never meshes, materials, GL textures or live actors.
 * Four 384² maps plus shelter flags fit in 3 MiB, even on the lowest tier. */
export class SceneSurfaceCache {
  private readonly samples = new Map<object, { variant: string; meta: object | null; data: SurfaceSamples }>();

  async getOrBuild(key: object, variant: string, meta: object | null, root: THREE.Object3D,
    options: SceneSurfaceHeightFieldOptions, pause?: () => Promise<boolean>) {
    const saved = this.samples.get(key);
    let data = saved?.variant === variant && saved.meta === meta ? saved.data : null;
    if (!data) {
      const steps = rasterizeSceneSurface(root, options);
      if (pause) {
        // Yield only between rows or complete geometry groups. A partial
        // height field must never be published to another scene load.
        let start = performance.now();
        let step = steps.next();
        while (!step.done) {
          if (performance.now() - start >= 5) {
            if (await pause()) return undefined;
            start = performance.now();
          }
          step = steps.next();
        }
        data = step.value;
      } else data = finishSurface(steps);
    }
    if (!data) return null;
    this.samples.delete(key);
    if (this.samples.size >= 4) this.samples.delete(this.samples.keys().next().value!);
    this.samples.set(key, { variant, meta, data });
    return createSurfaceTexture(data);
  }

  clear(): void {
    this.samples.clear();
  }
}

export function buildSceneSurfaceHeightField(
  root: THREE.Object3D, opts: SceneSurfaceHeightFieldOptions = {}
): TerrainHeightField | null {
  const data = finishSurface(rasterizeSceneSurface(root, opts));
  return data && createSurfaceTexture(data);
}

function createSurfaceTexture(samples: SurfaceSamples): TerrainHeightField {
  const { side, minX, minZ, spanX, spanZ, heights, minValidY, shelter } = samples;
  const count = side * side;
  let texture: THREE.DataTexture;
  if (shelter) {
    const halfOne = THREE.DataUtils.toHalfFloat(1);
    const data = new Uint16Array(count * 2);
    for (let i = 0; i < count; i++) {
      const h = Number.isFinite(heights[i]) ? heights[i] : minValidY;
      const clamped = Math.max(0, Math.min(65000, h - minValidY));
      data[i * 2] = THREE.DataUtils.toHalfFloat(clamped);
      data[i * 2 + 1] = shelter[i] ? halfOne : 0;
    }
    texture = new THREE.DataTexture(data, side, side, THREE.RGFormat, THREE.HalfFloatType);
  } else {
    const data = new Uint16Array(count);
    for (let i = 0; i < count; i++) {
      const h = Number.isFinite(heights[i]) ? heights[i] : minValidY;
      const clamped = Math.max(0, Math.min(65000, h - minValidY));
      data[i] = THREE.DataUtils.toHalfFloat(clamped);
    }
    texture = new THREE.DataTexture(data, side, side, THREE.RedFormat, THREE.HalfFloatType);
  }
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const rect = new THREE.Vector4(minX, minZ, 1 / spanX, 1 / spanZ);
  const base = new THREE.Vector2(minValidY, 0.5 / side);
  const invSpanX = 1 / spanX;
  const invSpanZ = 1 / spanZ;
  const sampleHeight = (wx: number, wz: number): number | null => {
    const u = (wx - minX) * invSpanX * side - 0.5;
    const v = (wz - minZ) * invSpanZ * side - 0.5;
    if (u < -0.5 || v < -0.5 || u > side - 0.5 || v > side - 0.5) return null;
    const ix = Math.max(0, Math.min(side - 1, Math.round(u)));
    const iz = Math.max(0, Math.min(side - 1, Math.round(v)));
    const h = heights[iz * side + ix];
    return Number.isFinite(h) ? h : null;
  };
  const sampleShelter = (wx: number, wz: number): number => {
    if (!shelter) return 0;
    const u = (wx - minX) * invSpanX * side - 0.5;
    const v = (wz - minZ) * invSpanZ * side - 0.5;
    if (u < -0.5 || v < -0.5 || u > side - 0.5 || v > side - 0.5) return 0;
    const ix = Math.max(0, Math.min(side - 1, Math.round(u)));
    const iz = Math.max(0, Math.min(side - 1, Math.round(v)));
    return shelter[iz * side + ix] ? 1 : 0;
  };
  return {
    texture,
    rect,
    base,
    sampleHeight,
    sampleShelter,
    dispose() {
      texture.dispose();
    },
  };
}
