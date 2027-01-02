import * as THREE from 'three';
import {
  hasAnyPaintedWater,
  isPointInPaintedWater,
} from '../../core/editor/waterBrush';
import type { SceneWaterConfig, WalkableAreaConfig } from '../../core/schema/modSchema';
import type { Jyx2NavObstacleMeta } from '../core/types';

export interface NavQueryOptions {
  /** Skip dynamic `characterObstacles` (used by NPCs so they don't self-block while respecting walls/props). */
  ignoreCharacterObstacles?: boolean;
  /** Skip a specific obstacle by its `nodePath` (e.g. a moving entity's own collider). */
  excludeObstacleNodePath?: string;
}

export interface VacatedNavOpening {
  nodePath: string;
  center: [number, number, number];
  halfExtents: [number, number, number];
  axisX: [number, number];
  axisZ: [number, number];
  floorY: number;
}

export const NAV_AREA_NORMAL = (1 << 0) | (1 << 2);
export const NAV_AREA_WATER = (1 << 2) | (1 << 3);
export const NAV_AREA_SECRET = (1 << 0) | (1 << 2) | (1 << 4);

interface NavMeshData {
  vertices: number[];
  indices: number[];
  areas?: number[];
}

export interface NavTriangle {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  centX: number;
  centY: number;
  centZ: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  area: number;
  neighbors: number[];
}

interface RuntimeNavObstacle extends Jyx2NavObstacleMeta {
  active: boolean;
}

const DEFAULT_AGENT_RADIUS = 0.35;
const SLIDE_ANGLES = [
  Math.PI / 6,
  -Math.PI / 6,
  (Math.PI * 55) / 180,
  (-Math.PI * 55) / 180,
  (Math.PI * 75) / 180,
  (-Math.PI * 75) / 180,
];

function closestPointOnTriangleXZ(
  px: number,
  pz: number,
  t: NavTriangle
): { x: number; y: number; z: number; distSq: number } {
  const abx = t.bx - t.ax, abz = t.bz - t.az;
  const acx = t.cx - t.ax, acz = t.cz - t.az;
  const apx = px - t.ax, apz = pz - t.az;

  const d1 = abx * apx + abz * apz;
  const d2 = acx * apx + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    return { x: t.ax, y: t.ay, z: t.az, distSq: (t.ax - px) ** 2 + (t.az - pz) ** 2 };
  }

  const bpx = px - t.bx, bpz = pz - t.bz;
  const d3 = abx * bpx + abz * bpz;
  const d4 = acx * bpx + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    return { x: t.bx, y: t.by, z: t.bz, distSq: (t.bx - px) ** 2 + (t.bz - pz) ** 2 };
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const qx = t.ax + v * abx;
    const qy = t.ay + v * (t.by - t.ay);
    const qz = t.az + v * abz;
    return { x: qx, y: qy, z: qz, distSq: (qx - px) ** 2 + (qz - pz) ** 2 };
  }

  const cpx = px - t.cx, cpz = pz - t.cz;
  const d5 = abx * cpx + abz * cpz;
  const d6 = acx * cpx + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    return { x: t.cx, y: t.cy, z: t.cz, distSq: (t.cx - px) ** 2 + (t.cz - pz) ** 2 };
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const qx = t.ax + w * acx;
    const qy = t.ay + w * (t.cy - t.ay);
    const qz = t.az + w * acz;
    return { x: qx, y: qy, z: qz, distSq: (qx - px) ** 2 + (qz - pz) ** 2 };
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const qx = t.bx + w * (t.cx - t.bx);
    const qy = t.by + w * (t.cy - t.by);
    const qz = t.bz + w * (t.cz - t.bz);
    return { x: qx, y: qy, z: qz, distSq: (qx - px) ** 2 + (qz - pz) ** 2 };
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const qx = t.ax + abx * v + acx * w;
  const qy = t.ay + (t.by - t.ay) * v + (t.cy - t.ay) * w;
  const qz = t.az + abz * v + acz * w;
  return { x: qx, y: qy, z: qz, distSq: (qx - px) ** 2 + (qz - pz) ** 2 };
}

export class NavMeshPathfinder {
  public readonly cellSize: number;
  public readonly tris: NavTriangle[] = [];
  private readonly grid = new Map<string, number[]>();
  private readonly stitchedPortals = new Map<string, [[number, number, number], [number, number, number]]>();
  private readonly obstacles: RuntimeNavObstacle[] = [];
  private readonly obstacleGrid = new Map<string, number[]>();
  private readonly obstacleCellSize = 4;
  private nearestVisits?: Uint32Array;
  private visitNumber = 0;
  private obstacleGridDirty = true;
  private dynamicObstacles: RuntimeNavObstacle[] = [];
  private characterObstacles: RuntimeNavObstacle[] = [];
  private vacatedOpenings: VacatedNavOpening[] = [];
  private walkableOverrides: WalkableAreaConfig | null = null;
  private paintedWater: SceneWaterConfig | null = null;
  private hasBlockingWater = false;
  private baseGroundBounds: { halfSize: number; defaultY: number } | null = null;
  private floorHeightSampler: ((x: number, refY: number, z: number) => number | null) | null = null;
  private hasManualWalkableCells = false;
  private hasManualBlockedCells = false;

  constructor(
    nav: NavMeshData | NavMeshPathfinder | null,
    cellSize = 8,
    obstacles?: Jyx2NavObstacleMeta[]
  ) {
    // A return trip may reuse the immutable triangulation and stitched portals.
    // Never inherit active doors, moving actors, floor callbacks or runtime edits.
    if (nav instanceof NavMeshPathfinder) {
      this.cellSize = nav.cellSize;
      this.tris = nav.tris;
      this.grid = nav.grid;
      this.stitchedPortals = nav.stitchedPortals;
      this.addStaticObstacles(nav.obstacles);
      return;
    }
    this.cellSize = cellSize;
    if (obstacles?.length) {
      for (const o of obstacles) {
        this.obstacles.push({ ...o, active: o.activeByDefault });
      }
    }
    if (nav) {
      for (const _ of this.build(nav)) { /* synchronous foreground load */ }
    }
  }

  /** Build the same immutable topology in small slices while waiting at a
   * portal. A foreground claim wakes the slice and runs the rest immediately. */
  public static async prepare(nav: NavMeshData, obstacles: Jyx2NavObstacleMeta[] | undefined,
    task: { yieldToFrame: () => Promise<void>; isCancelled: () => boolean }): Promise<NavMeshPathfinder | null> {
    const pathfinder = new NavMeshPathfinder(null, 8, obstacles);
    let slice = performance.now();
    for (const _ of pathfinder.build(nav)) {
      if (performance.now() - slice < 3) continue;
      await task.yieldToFrame();
      if (task.isCancelled()) return null;
      slice = performance.now();
    }
    return pathfinder;
  }

  private *build(nav: NavMeshData): Generator<void> {
    if (!nav.vertices?.length || !nav.indices?.length) return;
    const cellSize = this.cellSize;
    const v = nav.vertices;
    const idx = nav.indices;
    const areas = nav.areas;
    const edgeOwners = new Map<number | string, { triIdx: number; side: number; shared: boolean }>();

    // Preserve the 2 cm seam tolerance. Assign compact indices to the quantised
    // XZ coordinates so the inner loop does not build strings for every edge.
    const vertexIds = new Map<number | string, number>();
    const vertKey = (vx: number, vz: number) => {
      const x = Math.round(vx * 50), z = Math.round(vz * 50);
      const key = Math.abs(x) < 2 ** 25 && Math.abs(z) < 2 ** 25
        ? x * 2 ** 26 + z : `${x},${z}`;
      const hit = vertexIds.get(key);
      if (hit !== undefined) return hit;
      const id = vertexIds.size;
      vertexIds.set(key, id);
      return id;
    };
    const numericEdges = Number.isSafeInteger(idx.length * idx.length);
    const connect = (triIdx: number, side: number, u: number, w: number) => {
      if (u === w) return;
      const lo = Math.min(u, w), hi = Math.max(u, w);
      const key = numericEdges ? lo * idx.length + hi : `${lo}|${hi}`;
      const prev = edgeOwners.get(key);
      if (!prev) {
        edgeOwners.set(key, { triIdx, side, shared: false });
      } else if (prev.triIdx !== triIdx) {
        prev.shared = true;
        const tri = this.tris[triIdx], prevTri = this.tris[prev.triIdx];
        if (!tri.neighbors.includes(prev.triIdx)) tri.neighbors.push(prev.triIdx);
        if (!prevTri.neighbors.includes(triIdx)) prevTri.neighbors.push(triIdx);
      }
    };

    for (let i = 0; i + 2 < idx.length; i += 3) {
      if (i && i % (3 * 2048) === 0) yield;
      const i0 = idx[i] * 3;
      const i1 = idx[i + 1] * 3;
      const i2 = idx[i + 2] * 3;
      if (i0 + 2 >= v.length || i1 + 2 >= v.length || i2 + 2 >= v.length) continue;

      const ax = v[i0], ay = v[i0 + 1], az = v[i0 + 2];
      const bx = v[i1], by = v[i1 + 1], bz = v[i1 + 2];
      const cx = v[i2], cy = v[i2 + 1], cz = v[i2 + 2];

      const triIdx = this.tris.length;
      const minX = Math.min(ax, bx, cx) - 0.05;
      const maxX = Math.max(ax, bx, cx) + 0.05;
      const minZ = Math.min(az, bz, cz) - 0.05;
      const maxZ = Math.max(az, bz, cz) + 0.05;

      const tri: NavTriangle = {
        ax, ay, az,
        bx, by, bz,
        cx, cy, cz,
        centX: (ax + bx + cx) / 3,
        centY: (ay + by + cy) / 3,
        centZ: (az + bz + cz) / 3,
        minX, maxX, minZ, maxZ,
        area: areas?.[triIdx] ?? 0,
        neighbors: [],
      };
      this.tris.push(tri);

      const gx0 = Math.floor(minX / cellSize);
      const gx1 = Math.floor(maxX / cellSize);
      const gz0 = Math.floor(minZ / cellSize);
      const gz1 = Math.floor(maxZ / cellSize);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const gKey = `${gx},${gz}`;
          let bucket = this.grid.get(gKey);
          if (!bucket) {
            bucket = [];
            this.grid.set(gKey, bucket);
          }
          bucket.push(triIdx);
        }
      }

      const ka = vertKey(ax, az);
      const kb = vertKey(bx, bz);
      const kc = vertKey(cx, cz);
      connect(triIdx, 0, ka, kb);
      connect(triIdx, 1, kb, kc);
      connect(triIdx, 2, kc, ka);
    }

    // Stitch collinear T-junction boundary edges (e.g. Unity Recast tile seams at x=0)
    // using a spatial hash so neighbor stitching stays O(N).
    const boundaryEdges: Array<{
      triIdx: number;
      p0: [number, number, number];
      p1: [number, number, number];
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
      dirX: number;
      dirZ: number;
      len: number;
    }> = [];
    const edgeBuckets = new Map<string, number[]>();
    const edgeCellSize = Math.max(2, cellSize * 0.5);

    let visited = 0;
    for (const { triIdx, side, shared } of edgeOwners.values()) {
      if (++visited % 8192 === 0) yield;
      if (shared) continue;
      const t = this.tris[triIdx];
      // Only boundary edges need endpoint arrays for T-junction stitching.
      const p0: [number, number, number] = side === 0 ? [t.ax, t.ay, t.az]
        : side === 1 ? [t.bx, t.by, t.bz] : [t.cx, t.cy, t.cz];
      const p1: [number, number, number] = side === 0 ? [t.bx, t.by, t.bz]
        : side === 1 ? [t.cx, t.cy, t.cz] : [t.ax, t.ay, t.az];
      const dx = p1[0] - p0[0];
      const dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const bIdx = boundaryEdges.length;
      const minX = Math.min(p0[0], p1[0]) - 0.06;
      const maxX = Math.max(p0[0], p1[0]) + 0.06;
      const minZ = Math.min(p0[2], p1[2]) - 0.06;
      const maxZ = Math.max(p0[2], p1[2]) + 0.06;
      boundaryEdges.push({
        triIdx,
        p0,
        p1,
        minX,
        maxX,
        minZ,
        maxZ,
        dirX: dx / len,
        dirZ: dz / len,
        len,
      });
      const bx0 = Math.floor(minX / edgeCellSize);
      const bx1 = Math.floor(maxX / edgeCellSize);
      const bz0 = Math.floor(minZ / edgeCellSize);
      const bz1 = Math.floor(maxZ / edgeCellSize);
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let bz = bz0; bz <= bz1; bz++) {
          const bk = `${bx},${bz}`;
          let arr = edgeBuckets.get(bk);
          if (!arr) {
            arr = [];
            edgeBuckets.set(bk, arr);
          }
          arr.push(bIdx);
        }
      }
    }

    for (const bucket of edgeBuckets.values()) {
      if (++visited % 1024 === 0) yield;
      if (bucket.length < 2) continue;
      for (let i = 0; i < bucket.length; i++) {
        const ea = boundaryEdges[bucket[i]];
        for (let j = i + 1; j < bucket.length; j++) {
          const eb = boundaryEdges[bucket[j]];
          if (ea.triIdx === eb.triIdx) continue;
          if (ea.maxX < eb.minX || eb.maxX < ea.minX || ea.maxZ < eb.minZ || eb.maxZ < ea.minZ) {
            continue;
          }
          // Collinearity check
          const cross = Math.abs(ea.dirX * eb.dirZ - ea.dirZ * eb.dirX);
          if (cross > 0.05) continue;
          const offX = eb.p0[0] - ea.p0[0];
          const offZ = eb.p0[2] - ea.p0[2];
          const perpDist = Math.abs(offX * ea.dirZ - offZ * ea.dirX);
          if (perpDist > 0.06) continue;
          const t0 = offX * ea.dirX + offZ * ea.dirZ;
          const t1 = (eb.p1[0] - ea.p0[0]) * ea.dirX + (eb.p1[2] - ea.p0[2]) * ea.dirZ;
          const ovLo = Math.max(0, Math.min(t0, t1));
          const ovHi = Math.min(ea.len, Math.max(t0, t1));
          if (ovHi - ovLo < 0.05) continue;
          // Vertical continuity check at overlap midpoint
          const midFracA = (ovLo + ovHi) * 0.5 / ea.len;
          const midYA = ea.p0[1] + (ea.p1[1] - ea.p0[1]) * midFracA;
          const midXA = ea.p0[0] + ea.dirX * (ovLo + ovHi) * 0.5;
          const midZA = ea.p0[2] + ea.dirZ * (ovLo + ovHi) * 0.5;
          const midFracB = Math.max(
            0,
            Math.min(1, ((midXA - eb.p0[0]) * eb.dirX + (midZA - eb.p0[2]) * eb.dirZ) / eb.len)
          );
          const midYB = eb.p0[1] + (eb.p1[1] - eb.p0[1]) * midFracB;
          if (Math.abs(midYA - midYB) > 0.45) continue;

          const pairKey = ea.triIdx < eb.triIdx ? `${ea.triIdx}:${eb.triIdx}` : `${eb.triIdx}:${ea.triIdx}`;
          if (this.stitchedPortals.has(pairKey)) continue;
          const triA = this.tris[ea.triIdx];
          const triB = this.tris[eb.triIdx];
          if (!triA.neighbors.includes(eb.triIdx)) triA.neighbors.push(eb.triIdx);
          if (!triB.neighbors.includes(ea.triIdx)) triB.neighbors.push(ea.triIdx);

          const loFrac = ovLo / ea.len;
          const hiFrac = ovHi / ea.len;
          const pLo: [number, number, number] = [
            ea.p0[0] + ea.dirX * ovLo,
            ea.p0[1] + (ea.p1[1] - ea.p0[1]) * loFrac,
            ea.p0[2] + ea.dirZ * ovLo,
          ];
          const pHi: [number, number, number] = [
            ea.p0[0] + ea.dirX * ovHi,
            ea.p0[1] + (ea.p1[1] - ea.p0[1]) * hiFrac,
            ea.p0[2] + ea.dirZ * ovHi,
          ];
          this.stitchedPortals.set(pairKey, [pLo, pHi]);
        }
      }
    }
  }

  public get isEmpty(): boolean {
    return (
      this.tris.length === 0 &&
      !this.baseGroundBounds &&
      !this.hasManualWalkableCells &&
      this.vacatedOpenings.length === 0
    );
  }

  public setFloorHeightSampler(
    sampler: ((x: number, refY: number, z: number) => number | null) | null
  ): void {
    this.floorHeightSampler = sampler;
  }

  public sampleFloorHeight(x: number, refY: number, z: number): number | null {
    return this.floorHeightSampler ? this.floorHeightSampler(x, refY, z) : null;
  }

  public setBaseGroundBounds(bounds: { halfSize: number; defaultY: number } | null): void {
    this.baseGroundBounds = bounds;
  }

  public setWalkableOverrides(config: WalkableAreaConfig | null | undefined): void {
    this.walkableOverrides = config ?? null;
    this.hasManualWalkableCells = false;
    this.hasManualBlockedCells = false;
    if (config?.cells) {
      for (const v of Object.values(config.cells)) {
        if (v === 'walkable') this.hasManualWalkableCells = true;
        else if (v === 'blocked') this.hasManualBlockedCells = true;
      }
    }
  }

  public getWalkableOverrides(): WalkableAreaConfig | null {
    return this.walkableOverrides;
  }

  public setPaintedWater(water: SceneWaterConfig | null | undefined): void {
    this.paintedWater = water ?? null;
    this.hasBlockingWater = Boolean(
      water && water.blockWalkable !== false && hasAnyPaintedWater(water)
    );
  }

  public getPaintedWater(): SceneWaterConfig | null {
    return this.paintedWater;
  }

  public isBlockedByPaintedWater(
    x: number,
    z: number,
    areaMask = NAV_AREA_NORMAL
  ): boolean {
    if (!this.hasBlockingWater || !this.paintedWater) return false;
    // Boating / swimming mode (`NAV_AREA_WATER` bit 3) is allowed over water
    if ((areaMask & (1 << 3)) !== 0) return false;
    return isPointInPaintedWater(this.paintedWater, x, z);
  }

  public setDynamicObstacles(
    obstacles: Jyx2NavObstacleMeta[],
    vacatedOpenings: VacatedNavOpening[] = []
  ): void {
    this.dynamicObstacles = obstacles.map((o) => ({ ...o, active: o.activeByDefault }));
    this.vacatedOpenings = vacatedOpenings;
  }

  /** Body colliders of visible characters, refreshed by the engine while exploring. */
  public setCharacterObstacles(obstacles: Jyx2NavObstacleMeta[]): void {
    this.characterObstacles = obstacles.map((o) => ({ ...o, active: true }));
  }

  public getDynamicObstacles(): ReadonlyArray<Jyx2NavObstacleMeta> {
    return this.dynamicObstacles;
  }

  public getActiveObstacles(): Jyx2NavObstacleMeta[] {
    const out: Jyx2NavObstacleMeta[] = [];
    for (const o of this.obstacles) {
      if (o.active && o.carve) out.push(o);
    }
    for (const o of this.dynamicObstacles) {
      if (o.active && o.carve) out.push(o);
    }
    return out;
  }

  public getVacatedOpenings(): ReadonlyArray<VacatedNavOpening> {
    return this.vacatedOpenings;
  }

  public getBaseGroundBounds(): { halfSize: number; defaultY: number } | null {
    return this.baseGroundBounds;
  }

  public hasDynamicWalkableEdits(): boolean {
    return (
      this.tris.length === 0 ||
      this.dynamicObstacles.length > 0 ||
      this.vacatedOpenings.length > 0 ||
      this.hasManualWalkableCells ||
      this.hasManualBlockedCells ||
      this.hasBlockingWater
    );
  }

  public syncObstacleStates(resolver: (nodePath: string, defaultActive: boolean) => boolean): void {
    for (const o of this.obstacles) {
      o.active = resolver(o.nodePath, o.activeByDefault);
    }
  }

  private getManualCellOverride(x: number, z: number): 'walkable' | 'blocked' | undefined {
    const cfg = this.walkableOverrides;
    if (!cfg || (!this.hasManualWalkableCells && !this.hasManualBlockedCells)) return undefined;
    const cs = cfg.cellSize || 1.0;
    const gx = Math.floor(x / cs);
    const gz = Math.floor(z / cs);
    return cfg.cells[`${gx},${gz}`];
  }

  private isInsideVacatedOpening(x: number, z: number): VacatedNavOpening | null {
    for (let i = 0; i < this.vacatedOpenings.length; i++) {
      const op = this.vacatedOpenings[i];
      const dx = x - op.center[0];
      const dz = z - op.center[2];
      const lx = dx * op.axisX[0] + dz * op.axisX[1];
      const lz = dx * op.axisZ[0] + dz * op.axisZ[1];
      if (Math.abs(lx) <= op.halfExtents[0] && Math.abs(lz) <= op.halfExtents[2]) {
        return op;
      }
    }
    return null;
  }

  private resolveExtensionY(x: number, z: number, refY?: number, fallbackY?: number): number {
    const hintY = refY ?? fallbackY ?? this.walkableOverrides?.defaultY ?? this.baseGroundBounds?.defaultY ?? 0;
    if (this.floorHeightSampler) {
      const fy = this.floorHeightSampler(x, hintY, z);
      if (fy !== null && Number.isFinite(fy) && Math.abs(fy - hintY) <= 4.0) {
        return fy;
      }
    }
    return hintY;
  }

  public addStaticObstacles(extra: Jyx2NavObstacleMeta[]): void {
    if (!extra.length) return;
    for (const o of extra) {
      this.obstacles.push({ ...o, active: o.activeByDefault });
    }
    this.obstacleGridDirty = true;
  }

  private rebuildObstacleGridIfNeeded(): void {
    if (!this.obstacleGridDirty) return;
    this.obstacleGrid.clear();
    const cs = this.obstacleCellSize;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const maxR =
        o.shape === 'capsule'
          ? o.halfExtents[0]
          : Math.hypot(o.halfExtents[0], o.halfExtents[2]);
      const pad = maxR + DEFAULT_AGENT_RADIUS + 0.1;
      const gx0 = Math.floor((o.center[0] - pad) / cs);
      const gx1 = Math.floor((o.center[0] + pad) / cs);
      const gz0 = Math.floor((o.center[2] - pad) / cs);
      const gz1 = Math.floor((o.center[2] + pad) / cs);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const key = `${gx},${gz}`;
          let bucket = this.obstacleGrid.get(key);
          if (!bucket) {
            bucket = [];
            this.obstacleGrid.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
    this.obstacleGridDirty = false;
  }

  private checkSingleObstacle(
    o: RuntimeNavObstacle,
    x: number,
    z: number,
    refY?: number,
    inflateRadius = DEFAULT_AGENT_RADIUS,
    opts?: NavQueryOptions
  ): boolean {
    if (!o.active || !o.carve) return false;
    if (opts?.excludeObstacleNodePath && o.nodePath === opts.excludeObstacleNodePath) return false;
    if (refY !== undefined) {
      const minY = o.center[1] - o.halfExtents[1] - 0.5;
      const maxY = o.center[1] + o.halfExtents[1] + 0.5;
      if (refY + 1.8 < minY || refY > maxY) return false;
    }
    if (o.shape === 'capsule') {
      const r = o.halfExtents[0] + inflateRadius;
      const dx = x - o.center[0];
      const dz = z - o.center[2];
      return dx * dx + dz * dz < r * r;
    }
    const dx = x - o.center[0];
    const dz = z - o.center[2];
    const lx = dx * o.axisX[0] + dz * o.axisX[1];
    const lz = dx * o.axisZ[0] + dz * o.axisZ[1];
    return (
      Math.abs(lx) < o.halfExtents[0] + inflateRadius &&
      Math.abs(lz) < o.halfExtents[2] + inflateRadius
    );
  }

  private checkObstacleList(
    list: RuntimeNavObstacle[],
    x: number,
    z: number,
    refY?: number,
    inflateRadius = DEFAULT_AGENT_RADIUS,
    opts?: NavQueryOptions
  ): boolean {
    for (let i = 0; i < list.length; i++) {
      if (this.checkSingleObstacle(list[i], x, z, refY, inflateRadius, opts)) return true;
    }
    return false;
  }

  public isBlockedByObstacle(
    x: number,
    z: number,
    refY?: number,
    inflateRadius = DEFAULT_AGENT_RADIUS,
    opts?: NavQueryOptions
  ): boolean {
    if (this.obstacles.length > 0) {
      if (this.obstacles.length <= 24) {
        if (this.checkObstacleList(this.obstacles, x, z, refY, inflateRadius, opts)) return true;
      } else {
        this.rebuildObstacleGridIfNeeded();
        const cs = this.obstacleCellSize;
        const extraPad = Math.max(0, inflateRadius - DEFAULT_AGENT_RADIUS);
        const gx0 = Math.floor((x - extraPad) / cs);
        const gx1 = Math.floor((x + extraPad) / cs);
        const gz0 = Math.floor((z - extraPad) / cs);
        const gz1 = Math.floor((z + extraPad) / cs);
        if (gx0 === gx1 && gz0 === gz1) {
          const bucket = this.obstacleGrid.get(`${gx0},${gz0}`);
          if (bucket) {
            for (let i = 0; i < bucket.length; i++) {
              if (this.checkSingleObstacle(this.obstacles[bucket[i]], x, z, refY, inflateRadius, opts)) {
                return true;
              }
            }
          }
        } else {
          const seen = new Set<number>();
          for (let gx = gx0; gx <= gx1; gx++) {
            for (let gz = gz0; gz <= gz1; gz++) {
              const bucket = this.obstacleGrid.get(`${gx},${gz}`);
              if (!bucket) continue;
              for (let i = 0; i < bucket.length; i++) {
                const idx = bucket[i];
                if (seen.has(idx)) continue;
                seen.add(idx);
                if (this.checkSingleObstacle(this.obstacles[idx], x, z, refY, inflateRadius, opts)) {
                  return true;
                }
              }
            }
          }
        }
      }
    }
    if (
      this.dynamicObstacles.length > 0 &&
      this.checkObstacleList(this.dynamicObstacles, x, z, refY, inflateRadius, opts)
    ) {
      return true;
    }
    if (
      !opts?.ignoreCharacterObstacles &&
      this.characterObstacles.length > 0 &&
      this.checkObstacleList(this.characterObstacles, x, z, refY, inflateRadius, opts)
    ) {
      return true;
    }
    return false;
  }

  public sampleAt(
    x: number,
    z: number,
    refY?: number,
    areaMask = NAV_AREA_NORMAL,
    ignoreObstacles = false,
    opts?: NavQueryOptions
  ): { inside: boolean; y: number; triIdx: number } {
    const manualOv = this.getManualCellOverride(x, z);
    if (manualOv === 'blocked') {
      return { inside: false, y: refY ?? 0, triIdx: -1 };
    }
    // Painted water blocks land movement unless manually marked walkable (e.g. a bridge) or boating
    if (manualOv !== 'walkable' && this.isBlockedByPaintedWater(x, z, areaMask)) {
      return { inside: false, y: refY ?? 0, triIdx: -1 };
    }
    if (!ignoreObstacles && this.isBlockedByObstacle(x, z, refY, DEFAULT_AGENT_RADIUS, opts)) {
      return { inside: false, y: refY ?? 0, triIdx: -1 };
    }

    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    const candidateIds = this.grid.get(`${gx},${gz}`);

    let bestScore = Infinity;
    let bestY = refY ?? 0;
    let bestTri = -1;

    if (candidateIds && candidateIds.length > 0) {
      for (let k = 0; k < candidateIds.length; k++) {
        const ti = candidateIds[k];
        const t = this.tris[ti];
        if (((1 << t.area) & areaMask) === 0) continue;
        if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue;

        const v0x = t.cx - t.ax, v0z = t.cz - t.az;
        const v1x = t.bx - t.ax, v1z = t.bz - t.az;
        const v2x = x - t.ax, v2z = z - t.az;

        const dot00 = v0x * v0x + v0z * v0z;
        const dot01 = v0x * v1x + v0z * v1z;
        const dot02 = v0x * v2x + v0z * v2z;
        const dot11 = v1x * v1x + v1z * v1z;
        const dot12 = v1x * v2x + v1z * v2z;

        const denom = dot00 * dot11 - dot01 * dot01;
        if (Math.abs(denom) < 1e-7) continue;
        const invDenom = 1 / denom;
        const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
        const v = (dot00 * dot12 - dot01 * dot02) * invDenom;

        if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) {
          const y = t.ay + u * (t.cy - t.ay) + v * (t.by - t.ay);
          const dy = refY !== undefined ? Math.abs(y - refY) : 0;
          if (bestTri < 0 || dy < bestScore) {
            bestScore = dy;
            bestY = y;
            bestTri = ti;
          }
        }
      }
    }

    if (bestTri >= 0) {
      return { inside: true, y: bestY, triIdx: bestTri };
    }

    if (manualOv === 'walkable') {
      return { inside: true, y: this.resolveExtensionY(x, z, refY), triIdx: -2 };
    }

    const opening = this.isInsideVacatedOpening(x, z);
    if (opening) {
      return {
        inside: true,
        y: this.resolveExtensionY(x, z, refY, opening.floorY),
        triIdx: -3,
      };
    }

    if (this.tris.length === 0 && this.baseGroundBounds) {
      const hs = this.baseGroundBounds.halfSize;
      if (Math.abs(x) <= hs && Math.abs(z) <= hs) {
        return {
          inside: true,
          y: this.resolveExtensionY(x, z, refY, this.baseGroundBounds.defaultY),
          triIdx: -4,
        };
      }
    }

    return { inside: false, y: refY ?? 0, triIdx: -1 };
  }

  public findNearestTriangle(
    x: number,
    z: number,
    refY?: number,
    maxCellsRadius = 4,
    areaMask = NAV_AREA_NORMAL,
    ignoreObstacles = false,
    minY?: number,
    opts?: NavQueryOptions
  ): { triIdx: number; point: THREE.Vector3 } | null {
    const direct = this.sampleAt(x, z, refY, areaMask, ignoreObstacles, opts);
    if (direct.inside && (minY === undefined || direct.y >= minY)) {
      return { triIdx: direct.triIdx, point: new THREE.Vector3(x, direct.y, z) };
    }

    const cgx = Math.floor(x / this.cellSize);
    const cgz = Math.floor(z / this.cellSize);
    let bestTri = -1;
    let bestScore = Infinity;
    let bestX = x;
    let bestY = refY ?? 0;
    let bestZ = z;
    // Many nearby tree probes visit the same overlapping cells. Reuse one
    // visit stamp per triangle instead of allocating a large Set per probe.
    const visits = this.nearestVisits ??= new Uint32Array(this.tris.length);
    if (this.visitNumber === 0xffffffff) {
      this.visitNumber = 0;
      visits.fill(0);
    }
    const visit = ++this.visitNumber;

    for (let dx = -maxCellsRadius; dx <= maxCellsRadius; dx++) {
      for (let dz = -maxCellsRadius; dz <= maxCellsRadius; dz++) {
        const ids = this.grid.get(`${cgx + dx},${cgz + dz}`);
        if (!ids) continue;
        for (const ti of ids) {
          if (visits[ti] === visit) continue;
          visits[ti] = visit;
          const t = this.tris[ti];
          if (((1 << t.area) & areaMask) === 0) continue;
          // A tree probe often shares a cell with hundreds of triangles.
          // The padded XZ bounds give a lower bound even on stacked floors.
          const gapX = Math.max(0, t.minX - x, x - t.maxX);
          const gapZ = Math.max(0, t.minZ - z, z - t.maxZ);
          if (gapX * gapX + gapZ * gapZ >= bestScore) continue;
          const cp = closestPointOnTriangleXZ(x, z, t);
          if (minY !== undefined && cp.y < minY) continue;
          const dy = refY !== undefined ? Math.abs(cp.y - refY) : 0;
          const score = cp.distSq + dy * dy * 0.25;
          if (score < bestScore) {
            if (!ignoreObstacles && this.isBlockedByObstacle(cp.x, cp.z, cp.y, DEFAULT_AGENT_RADIUS, opts)) continue;
            bestScore = score;
            bestTri = ti;
            bestX = cp.x;
            bestY = cp.y;
            bestZ = cp.z;
          }
        }
      }
    }

    if (bestTri < 0) return null;
    return { triIdx: bestTri, point: new THREE.Vector3(bestX, bestY, bestZ) };
  }

  public samplePosition(
    pos: { x: number; y: number; z: number },
    maxDistance = 2.5,
    areaMask = NAV_AREA_NORMAL,
    minY?: number,
    opts?: NavQueryOptions
  ): { x: number; y: number; z: number; area: number } | null {
    const direct = this.sampleAt(pos.x, pos.z, pos.y, areaMask, false, opts);
    if (direct.inside && (minY === undefined || direct.y >= minY)) {
      const area = direct.triIdx >= 0 ? this.tris[direct.triIdx].area : 0;
      return { x: pos.x, y: direct.y, z: pos.z, area };
    }
    if (
      minY === undefined &&
      (this.hasDynamicWalkableEdits() || this.isBlockedByObstacle(pos.x, pos.z, pos.y, DEFAULT_AGENT_RADIUS, opts))
    ) {
      const near = this.findNearestWalkablePoint(pos.x, pos.z, pos.y, maxDistance, areaMask, opts);
      if (near) return { x: near.x, y: near.y, z: near.z, area: 0 };
    }
    const maxR = Math.max(1, Math.ceil(maxDistance / this.cellSize) + 1);
    const nearest = this.findNearestTriangle(pos.x, pos.z, pos.y, maxR, areaMask, false, minY, opts);
    if (!nearest) return null;
    if (this.getManualCellOverride(nearest.point.x, nearest.point.z) === 'blocked') return null;
    const dist = Math.hypot(nearest.point.x - pos.x, nearest.point.z - pos.z);
    if (dist > maxDistance) return null;
    return {
      x: nearest.point.x,
      y: nearest.point.y,
      z: nearest.point.z,
      area: this.tris[nearest.triIdx].area,
    };
  }

  private findNearestWalkablePoint(
    x: number,
    z: number,
    refY: number,
    maxRadius: number,
    areaMask: number,
    opts?: NavQueryOptions
  ): THREE.Vector3 | null {
    const direct = this.sampleAt(x, z, refY, areaMask, false, opts);
    if (direct.inside) return new THREE.Vector3(x, direct.y, z);
    const step = 0.35;
    const maxRings = Math.max(1, Math.ceil(maxRadius / step));
    let best: THREE.Vector3 | null = null;
    let bestD2 = Infinity;
    for (let ring = 1; ring <= maxRings; ring++) {
      const r = ring * step;
      const samples = Math.max(12, ring * 10);
      for (let i = 0; i < samples; i++) {
        const ang = (i / samples) * Math.PI * 2;
        const cx = x + Math.cos(ang) * r;
        const cz = z + Math.sin(ang) * r;
        const h = this.sampleAt(cx, cz, refY, areaMask, false, opts);
        if (h.inside) {
          const d2 = (cx - x) ** 2 + (cz - z) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = new THREE.Vector3(cx, h.y, cz);
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  private traceSegment(
    ax: number,
    az: number,
    ay: number,
    bx: number,
    bz: number,
    areaMask = NAV_AREA_NORMAL,
    stepSize = 0.22,
    opts?: NavQueryOptions
  ): { walkable: boolean; endY: number } {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(dist / stepSize));
    let curY = ay;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = ax + (bx - ax) * t;
      const sz = az + (bz - az) * t;
      const hit = this.sampleAt(sx, sz, curY, areaMask, false, opts);
      if (!hit.inside || Math.abs(hit.y - curY) > 1.25) {
        return { walkable: false, endY: curY };
      }
      curY = hit.y;
    }
    return { walkable: true, endY: curY };
  }

  public isSegmentWalkable(
    ax: number,
    az: number,
    ay: number,
    bx: number,
    bz: number,
    areaMask = NAV_AREA_NORMAL,
    stepSize = 0.22,
    opts?: NavQueryOptions
  ): boolean {
    return this.traceSegment(ax, az, ay, bx, bz, areaMask, stepSize, opts).walkable;
  }

  /**
   * Moves incrementally across the NavMesh while blocking thin-wall tunneling,
   * carving obstacles, and out-of-bounds leakage; smoothly slides along edges.
   */
  public moveAlongNavMesh(
    curPos: { x: number; y: number; z: number },
    nextX: number,
    nextZ: number,
    areaMask = NAV_AREA_NORMAL,
    opts?: NavQueryOptions
  ): { moved: boolean; x: number; y: number; z: number } {
    const dx = nextX - curPos.x;
    const dz = nextZ - curPos.z;
    const stepDist = Math.hypot(dx, dz);
    const curHit = this.sampleAt(curPos.x, curPos.z, curPos.y, areaMask, false, opts);

    if (stepDist < 1e-6) {
      return {
        moved: false,
        x: curPos.x,
        y: curHit.inside ? curHit.y : curPos.y,
        z: curPos.z,
      };
    }

    if (curHit.inside) {
      const fullSeg = this.traceSegment(curPos.x, curPos.z, curHit.y, nextX, nextZ, areaMask, 0.22, opts);
      if (fullSeg.walkable) {
        return { moved: true, x: nextX, y: fullSeg.endY, z: nextZ };
      }

      // Binary search maximal straight approach flush against edge/obstacle
      let lo = 0;
      let hi = 1;
      let safeY = curHit.y;
      for (let iter = 0; iter < 4; iter++) {
        const mid = (lo + hi) * 0.5;
        const probe = this.traceSegment(
          curPos.x,
          curPos.z,
          curHit.y,
          curPos.x + dx * mid,
          curPos.z + dz * mid,
          areaMask,
          0.22,
          opts
        );
        if (probe.walkable) {
          lo = mid;
          safeY = probe.endY;
        } else {
          hi = mid;
        }
      }

      const baseX = lo > 0.05 ? curPos.x + dx * lo : curPos.x;
      const baseZ = lo > 0.05 ? curPos.z + dz * lo : curPos.z;
      const baseY = lo > 0.05 ? safeY : curHit.y;
      const remDist = Math.max(stepDist * 0.35, stepDist * (1 - lo));
      const ux = dx / stepDist;
      const uz = dz / stepDist;

      // Tangent slide candidates ordered by alignment with desired direction
      const dirs: Array<{ cx: number; cz: number; align: number }> = [];
      if (Math.abs(ux) > 0.05) {
        const sx = Math.sign(ux);
        dirs.push({ cx: sx, cz: 0, align: Math.abs(ux) });
      }
      if (Math.abs(uz) > 0.05) {
        const sz = Math.sign(uz);
        dirs.push({ cx: 0, cz: sz, align: Math.abs(uz) });
      }
      for (const ang of SLIDE_ANGLES) {
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const cx = ux * c - uz * s;
        const cz = ux * s + uz * c;
        const align = cx * ux + cz * uz;
        if (align > 0.08) dirs.push({ cx, cz, align });
      }
      dirs.sort((a, b) => b.align - a.align);

      const tryDoorwayFunnelSlide = (): { moved: boolean; x: number; y: number; z: number } | null => {
        // Only assist around static baked doorway jambs, never around closed dynamic gates or NPCs.
        if (this.isBlockedByObstacle(baseX + ux * 0.25, baseZ + uz * 0.25, baseY)) {
          return null;
        }
        const probeDepth = Math.max(0.85, stepDist * 2.5);
        const lateralDirs: Array<[number, number]> = [
          [-uz, ux],
          [uz, -ux],
        ];
        // When moving nearly along a cardinal axis (e.g. W+A under isometric yaw), also probe
        // exact cardinal wall tangents so a flat axis-aligned doorway jamb stays on-mesh.
        if (Math.abs(uz) > 0.85 && Math.abs(ux) > 0.01) {
          lateralDirs.push([1, 0], [-1, 0]);
        } else if (Math.abs(ux) > 0.85 && Math.abs(uz) > 0.01) {
          lateralDirs.push([0, 1], [0, -1]);
        }
        const fwdAxisX = Math.abs(uz) > 0.85 ? 0 : ux;
        const fwdAxisZ = Math.abs(uz) > 0.85 ? Math.sign(uz) : Math.abs(ux) > 0.85 ? 0 : uz;
        const fwdCheckX = Math.abs(ux) > 0.85 ? Math.sign(ux) : fwdAxisX;
        const fwdCheckZ = Math.abs(ux) > 0.85 ? 0 : fwdAxisZ;

        let bestLx = 0;
        let bestLz = 0;
        let bestLateralDist = Infinity;
        for (const [lx, lz] of lateralDirs) {
          // Never funnel opposite a strong diagonal intent (prevents corner oscillation).
          if (lx * ux + lz * uz < -0.25) continue;
          let prevX = baseX;
          let prevZ = baseZ;
          let prevY = baseY;
          for (let d = 0.2; d <= 1.41; d += 0.2) {
            const px = baseX + lx * d;
            const pz = baseZ + lz * d;
            const latSeg = this.traceSegment(prevX, prevZ, prevY, px, pz, areaMask, 0.14);
            if (!latSeg.walkable) break;
            prevX = px;
            prevZ = pz;
            prevY = latSeg.endY;
            const fwdSeg = this.traceSegment(
              px,
              pz,
              prevY,
              px + fwdCheckX * probeDepth,
              pz + fwdCheckZ * probeDepth,
              areaMask,
              0.14
            );
            if (fwdSeg.walkable) {
              if (d < bestLateralDist) {
                bestLateralDist = d;
                bestLx = lx;
                bestLz = lz;
              }
              break;
            }
          }
        }
        if (!Number.isFinite(bestLateralDist)) return null;
        const slideStep = Math.min(remDist, bestLateralDist);
        for (const frac of [1.0, 0.5]) {
          const candX = baseX + bestLx * slideStep * frac;
          const candZ = baseZ + bestLz * slideStep * frac;
          const seg = this.traceSegment(baseX, baseZ, baseY, candX, candZ, areaMask, 0.14, opts);
          if (seg.walkable) {
            return { moved: true, x: candX, y: seg.endY, z: candZ };
          }
        }
        return null;
      };

      let weakSlideFallback: { moved: boolean; x: number; y: number; z: number } | null = null;
      for (const d of dirs) {
        for (const frac of [1.0, 0.5]) {
          const candX = baseX + d.cx * remDist * frac;
          const candZ = baseZ + d.cz * remDist * frac;
          const seg = this.traceSegment(baseX, baseZ, baseY, candX, candZ, areaMask, 0.22, opts);
          if (seg.walkable) {
            if (d.align >= 0.2) {
              return { moved: true, x: candX, y: seg.endY, z: candZ };
            }
            if (!weakSlideFallback) {
              weakSlideFallback = { moved: true, x: candX, y: seg.endY, z: candZ };
            }
            break;
          }
        }
      }

      const funneled = tryDoorwayFunnelSlide();
      if (funneled) return funneled;
      if (weakSlideFallback) return weakSlideFallback;

      if (lo > 0.05) {
        return { moved: true, x: baseX, y: baseY, z: baseZ };
      }
      return { moved: false, x: curPos.x, y: curHit.y, z: curPos.z };
    }

    // Off-mesh recovery: only permit stepping strictly closer to nearest walkable point
    const nearest = this.hasDynamicWalkableEdits()
      ? (() => {
          const pt = this.findNearestWalkablePoint(curPos.x, curPos.z, curPos.y, 12, areaMask, opts);
          return pt ? { point: pt } : null;
        })()
      : this.findNearestTriangle(curPos.x, curPos.z, curPos.y, 4, areaMask, false, undefined, opts);
    if (!nearest) {
      return { moved: false, x: curPos.x, y: curPos.y, z: curPos.z };
    }
    const curD2 = (curPos.x - nearest.point.x) ** 2 + (curPos.z - nearest.point.z) ** 2;
    const nextD2 = (nextX - nearest.point.x) ** 2 + (nextZ - nearest.point.z) ** 2;
    if (nextD2 < curD2) {
      const recovered = this.sampleAt(nextX, nextZ, nearest.point.y, areaMask, false, opts);
      return {
        moved: true,
        x: nextX,
        y: recovered.inside ? recovered.y : THREE.MathUtils.lerp(curPos.y, nearest.point.y, 0.5),
        z: nextZ,
      };
    }
    return { moved: false, x: curPos.x, y: curPos.y, z: curPos.z };
  }

  private isSegmentClearOfObstacles(
    ax: number,
    az: number,
    ay: number,
    bx: number,
    bz: number,
    by: number,
    opts?: NavQueryOptions
  ): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.min(48, Math.ceil(dist / 0.25)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (
        this.isBlockedByObstacle(
          ax + (bx - ax) * t,
          az + (bz - az) * t,
          ay + (by - ay) * t,
          DEFAULT_AGENT_RADIUS,
          opts
        )
      ) {
        return false;
      }
    }
    return true;
  }

  private getPortalSegment(
    aIdx: number,
    bIdx: number
  ): [[number, number, number], [number, number, number]] | null {
    const a = this.tris[aIdx];
    const b = this.tris[bIdx];
    const vertsA: Array<[number, number, number]> = [
      [a.ax, a.ay, a.az],
      [a.bx, a.by, a.bz],
      [a.cx, a.cy, a.cz],
    ];
    const vertsB: Array<[number, number, number]> = [
      [b.ax, b.ay, b.az],
      [b.bx, b.by, b.bz],
      [b.cx, b.cy, b.cz],
    ];
    const shared: Array<[number, number, number]> = [];
    for (const va of vertsA) {
      for (const vb of vertsB) {
        if (Math.abs(va[0] - vb[0]) < 0.03 && Math.abs(va[2] - vb[2]) < 0.03) {
          shared.push(va);
          break;
        }
      }
    }
    if (shared.length >= 2) {
      return [shared[0], shared[1]];
    }
    const pairKey = aIdx < bIdx ? `${aIdx}:${bIdx}` : `${bIdx}:${aIdx}`;
    return this.stitchedPortals.get(pairKey) ?? null;
  }

  private findOppositeVertex(
    triIdx: number,
    p0: [number, number, number],
    p1: [number, number, number]
  ): [number, number, number] {
    const t = this.tris[triIdx];
    const verts: Array<[number, number, number]> = [
      [t.ax, t.ay, t.az],
      [t.bx, t.by, t.bz],
      [t.cx, t.cy, t.cz],
    ];
    let best = verts[0];
    let bestDist = -1;
    const ex = p1[0] - p0[0];
    const ez = p1[2] - p0[2];
    const eLen = Math.hypot(ex, ez) || 1;
    for (const v of verts) {
      const areaDist = Math.abs((v[0] - p0[0]) * ez - (v[2] - p0[2]) * ex) / eLen;
      if (areaDist > bestDist) {
        bestDist = areaDist;
        best = v;
      }
    }
    return best;
  }

  /**
   * Dense portal clearance sampling that never skips obstacle checks when a triangle centroid
   * sits inside an obstacle (prevents false-positive leaks through perimeter air walls and
   * false-negative disconnects across wide triangles partially touched by an NPC capsule).
   */
  private sampleClearPortalPoints(
    aIdx: number,
    bIdx: number,
    opts?: NavQueryOptions
  ): THREE.Vector3[] {
    const a = this.tris[aIdx];
    const b = this.tris[bIdx];
    const portal = this.getPortalSegment(aIdx, bIdx);
    if (!portal) {
      const mx = (a.centX + b.centX) * 0.5;
      const my = (a.centY + b.centY) * 0.5;
      const mz = (a.centZ + b.centZ) * 0.5;
      if (this.isBlockedByObstacle(mx, mz, my, DEFAULT_AGENT_RADIUS, opts)) return [];
      if (!this.isSegmentClearOfObstacles(a.centX, a.centZ, a.centY, mx, mz, my, opts)) return [];
      if (!this.isSegmentClearOfObstacles(mx, mz, my, b.centX, b.centZ, b.centY, opts)) return [];
      return [new THREE.Vector3(mx, my, mz)];
    }
    const [p0, p1] = portal;
    const edgeLen = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    const sampleCount = Math.min(15, Math.max(3, Math.ceil(edgeLen / 0.75)));
    const oppA = this.findOppositeVertex(aIdx, p0, p1);
    const oppB = this.findOppositeVertex(bIdx, p0, p1);
    const out: THREE.Vector3[] = [];
    for (let k = 0; k < sampleCount; k++) {
      const frac = (k + 0.5) / sampleCount;
      const px = p0[0] + (p1[0] - p0[0]) * frac;
      const py = p0[1] + (p1[1] - p0[1]) * frac;
      const pz = p0[2] + (p1[2] - p0[2]) * frac;
      if (this.isBlockedByObstacle(px, pz, py, DEFAULT_AGENT_RADIUS, opts)) continue;

      const daX = oppA[0] - px;
      const daZ = oppA[2] - pz;
      const daLen = Math.hypot(daX, daZ);
      if (daLen > 0.02) {
        const stepA = Math.min(0.35, daLen * 0.45);
        const ax = px + (daX / daLen) * stepA;
        const az = pz + (daZ / daLen) * stepA;
        const ay = py + (oppA[1] - py) * (stepA / daLen);
        if (this.isBlockedByObstacle(ax, az, ay, DEFAULT_AGENT_RADIUS, opts)) continue;
        if (!this.isSegmentClearOfObstacles(ax, az, ay, px, pz, py, opts)) continue;
      }

      const dbX = oppB[0] - px;
      const dbZ = oppB[2] - pz;
      const dbLen = Math.hypot(dbX, dbZ);
      if (dbLen > 0.02) {
        const stepB = Math.min(0.35, dbLen * 0.45);
        const bx = px + (dbX / dbLen) * stepB;
        const bz = pz + (dbZ / dbLen) * stepB;
        const by = py + (oppB[1] - py) * (stepB / dbLen);
        if (this.isBlockedByObstacle(bx, bz, by, DEFAULT_AGENT_RADIUS, opts)) continue;
        if (!this.isSegmentClearOfObstacles(px, pz, py, bx, bz, by, opts)) continue;
      }
      out.push(new THREE.Vector3(px, py, pz));
    }
    return out;
  }

  private pickPortalCrossing(
    aIdx: number,
    bIdx: number,
    entryPt: THREE.Vector3,
    endPt: THREE.Vector3,
    opts?: NavQueryOptions,
    hasActiveObstacles = true
  ): { crossPt: THREE.Vector3; viaPt: THREE.Vector3 | null } | null {
    const portalPts = hasActiveObstacles ? this.sampleClearPortalPoints(aIdx, bIdx, opts) : [];
    if (!hasActiveObstacles) {
      const portal = this.getPortalSegment(aIdx, bIdx);
      if (!portal) {
        const a = this.tris[aIdx];
        const b = this.tris[bIdx];
        return {
          crossPt: new THREE.Vector3(
            (a.centX + b.centX) * 0.5,
            (a.centY + b.centY) * 0.5,
            (a.centZ + b.centZ) * 0.5
          ),
          viaPt: null,
        };
      }
      const [p0, p1] = portal;
      return {
        crossPt: new THREE.Vector3(
          (p0[0] + p1[0]) * 0.5,
          (p0[1] + p1[1]) * 0.5,
          (p0[2] + p1[2]) * 0.5
        ),
        viaPt: null,
      };
    }
    if (portalPts.length === 0) return null;

    let bestPt: THREE.Vector3 | null = null;
    let bestScore = Infinity;
    for (const s of portalPts) {
      if (!this.isSegmentClearOfObstacles(entryPt.x, entryPt.z, entryPt.y, s.x, s.z, s.y, opts)) {
        continue;
      }
      const score =
        Math.hypot(s.x - entryPt.x, s.z - entryPt.z) +
        Math.hypot(endPt.x - s.x, endPt.z - s.z) * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestPt = s;
      }
    }
    if (bestPt) return { crossPt: bestPt, viaPt: null };

    // Single capsule/prop may sit inside a large triangle directly between entryPt and portal.
    // Try routing around it via an inset corner of triangle `aIdx`.
    const t = this.tris[aIdx];
    const corners: Array<[number, number, number]> = [
      [t.ax, t.ay, t.az],
      [t.bx, t.by, t.bz],
      [t.cx, t.cy, t.cz],
    ];
    let bestVia: THREE.Vector3 | null = null;
    let bestViaPt: THREE.Vector3 | null = null;
    let bestViaScore = Infinity;
    for (const v of corners) {
      const dcx = t.centX - v[0];
      const dcz = t.centZ - v[2];
      const dLen = Math.hypot(dcx, dcz);
      const frac = dLen > 0.05 ? Math.min(0.45, 0.38 / dLen) : 0;
      const cx = v[0] + dcx * frac;
      const cy = v[1] + (t.centY - v[1]) * frac;
      const cz = v[2] + dcz * frac;
      if (this.isBlockedByObstacle(cx, cz, cy, DEFAULT_AGENT_RADIUS, opts)) continue;
      if (!this.isSegmentClearOfObstacles(entryPt.x, entryPt.z, entryPt.y, cx, cz, cy, opts)) {
        continue;
      }
      for (const s of portalPts) {
        if (!this.isSegmentClearOfObstacles(cx, cz, cy, s.x, s.z, s.y, opts)) continue;
        const score =
          Math.hypot(cx - entryPt.x, cz - entryPt.z) +
          Math.hypot(s.x - cx, s.z - cz) +
          Math.hypot(endPt.x - s.x, endPt.z - s.z) * 0.25;
        if (score < bestViaScore) {
          bestViaScore = score;
          bestVia = new THREE.Vector3(cx, cy, cz);
          bestViaPt = s;
        }
      }
    }
    if (bestVia && bestViaPt) return { crossPt: bestViaPt, viaPt: bestVia };
    return null;
  }

  /**
   * Line-of-sight walkability test across navmesh triangles & obstacles.
   */
  public hasLineOfSight(
    a: THREE.Vector3,
    b: THREE.Vector3,
    areaMask = NAV_AREA_NORMAL,
    opts?: NavQueryOptions
  ): boolean {
    return this.isSegmentWalkable(a.x, a.z, a.y, b.x, b.z, areaMask, 0.22, opts);
  }

  /**
   * Finds furthest walkable point along straight line from start toward goal before hitting edge/obstacle.
   */
  private maxWalkablePointAlongRay(
    start: THREE.Vector3,
    goal: THREE.Vector3,
    areaMask: number,
    opts?: NavQueryOptions
  ): THREE.Vector3 | null {
    const startHit = this.sampleAt(start.x, start.z, start.y, areaMask, false, opts);
    if (!startHit.inside) return null;
    const dx = goal.x - start.x;
    const dz = goal.z - start.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.25) return null;

    let bestT = 0;
    let bestY = startHit.y;
    const samples = Math.min(80, Math.max(8, Math.ceil(dist / 0.35)));
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const sx = start.x + dx * t;
      const sz = start.z + dz * t;
      const hit = this.sampleAt(sx, sz, bestY, areaMask, false, opts);
      if (!hit.inside || Math.abs(hit.y - bestY) > 1.25) break;
      bestT = t;
      bestY = hit.y;
    }
    if (bestT <= 0) return null;
    return new THREE.Vector3(start.x + dx * bestT, bestY, start.z + dz * bestT);
  }

  /**
   * Hybrid 8-connected Grid A* used whenever dynamic wall colliders, vacated openings,
   * user-painted walkable/blocked overrides, or procedural scenes are active.
   */
  private findPathOnHybridGrid(
    start: THREE.Vector3,
    goal: THREE.Vector3,
    maxExpansions: number,
    areaMask: number,
    opts?: NavQueryOptions
  ): THREE.Vector3[] {
    const startPt = this.findNearestWalkablePoint(start.x, start.z, start.y, 8, areaMask, opts);
    const goalPt = this.findNearestWalkablePoint(goal.x, goal.z, goal.y, 12, areaMask, opts);
    if (!startPt || !goalPt) return [];
    if (this.hasLineOfSight(startPt, goalPt, areaMask, opts)) {
      return [goalPt];
    }

    const step = Math.max(0.5, Math.min(0.85, (this.walkableOverrides?.cellSize ?? 1.0) * 0.75));
    const toCell = (p: THREE.Vector3): [number, number] => [
      Math.round(p.x / step),
      Math.round(p.z / step),
    ];
    const [sx, sz] = toCell(startPt);
    const [gx, gz] = toCell(goalPt);
    const keyOf = (cx: number, cz: number) => `${cx},${cz}`;

    const startKey = keyOf(sx, sz);
    const goalKey = keyOf(gx, gz);
    const gScore = new Map<string, number>([[startKey, 0]]);
    const cameFrom = new Map<string, string>();
    const nodePos = new Map<string, THREE.Vector3>([[startKey, startPt.clone()]]);
    const closed = new Set<string>();

    const heap: Array<[number, string, number, number]> = [
      [Math.hypot(gx - sx, gz - sz) * step, startKey, sx, sz],
    ];
    const pushHeap = (item: [number, string, number, number]) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const popHeap = (): [number, string, number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        while (true) {
          let s = i;
          const l = i * 2 + 1;
          const r = i * 2 + 2;
          if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
          if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
          if (s === i) break;
          [heap[i], heap[s]] = [heap[s], heap[i]];
          i = s;
        }
      }
      return top;
    };

    const DIRS: Array<[number, number, number]> = [
      [1, 0, step],
      [-1, 0, step],
      [0, 1, step],
      [0, -1, step],
      [1, 1, step * Math.SQRT2],
      [1, -1, step * Math.SQRT2],
      [-1, 1, step * Math.SQRT2],
      [-1, -1, step * Math.SQRT2],
    ];

    let reachedKey = startKey;
    let bestH = Math.hypot(gx - sx, gz - sz) * step;
    let expansions = 0;
    const sampleCache = new Map<string, { inside: boolean; y: number }>();
    const sampleCell = (cx: number, cz: number, refY: number) => {
      const k = keyOf(cx, cz);
      const cached = sampleCache.get(k);
      if (cached) return cached;
      const hit = this.sampleAt(cx * step, cz * step, refY, areaMask, false, opts);
      const val = { inside: hit.inside, y: hit.y };
      sampleCache.set(k, val);
      return val;
    };

    while (heap.length > 0 && expansions < maxExpansions) {
      const [, curKey, cx, cz] = popHeap();
      if (closed.has(curKey)) continue;
      closed.add(curKey);
      expansions++;

      if (curKey === goalKey || (Math.abs(cx - gx) <= 1 && Math.abs(cz - gz) <= 1)) {
        const curP = nodePos.get(curKey)!;
        if (this.hasLineOfSight(curP, goalPt, areaMask, opts)) {
          reachedKey = curKey;
          break;
        }
      }

      const curH = Math.hypot(gx - cx, gz - cz) * step;
      if (curH < bestH) {
        bestH = curH;
        reachedKey = curKey;
      }

      const curP = nodePos.get(curKey)!;
      const curG = gScore.get(curKey) ?? Infinity;

      for (const [dx, dz, cost] of DIRS) {
        const nx = cx + dx;
        const nz = cz + dz;
        const nk = keyOf(nx, nz);
        if (closed.has(nk)) continue;
        // Prevent diagonal corner-cutting through walls
        if (dx !== 0 && dz !== 0) {
          if (!sampleCell(cx + dx, cz, curP.y).inside || !sampleCell(cx, cz + dz, curP.y).inside) {
            continue;
          }
        }
        const nh = sampleCell(nx, nz, curP.y);
        if (!nh.inside || Math.abs(nh.y - curP.y) > 1.25) continue;
        const tentG = curG + cost;
        if (tentG < (gScore.get(nk) ?? Infinity)) {
          cameFrom.set(nk, curKey);
          gScore.set(nk, tentG);
          nodePos.set(nk, new THREE.Vector3(nx * step, nh.y, nz * step));
          const h = Math.hypot(gx - nx, gz - nz) * step;
          pushHeap([tentG + h, nk, nx, nz]);
        }
      }
    }

    const raw: THREE.Vector3[] = [];
    let cur: string | undefined = reachedKey;
    while (cur && cur !== startKey) {
      const pt = nodePos.get(cur);
      if (pt) raw.push(pt);
      cur = cameFrom.get(cur);
    }
    raw.reverse();
    const lastPt = raw.length > 0 ? raw[raw.length - 1] : startPt;
    if (this.hasLineOfSight(lastPt, goalPt, areaMask, opts)) {
      raw.push(goalPt.clone());
    }
    if (raw.length === 0) {
      const clipped = this.maxWalkablePointAlongRay(startPt, goalPt, areaMask, opts);
      return clipped ? [clipped] : [];
    }

    // String-pull smoothed path using strict LOS
    const smoothed: THREE.Vector3[] = [];
    let anchor = startPt.clone();
    let idxCursor = 0;
    while (idxCursor < raw.length) {
      let furthest = idxCursor;
      for (let probe = Math.min(raw.length - 1, idxCursor + 18); probe > idxCursor; probe--) {
        if (this.hasLineOfSight(anchor, raw[probe], areaMask, opts)) {
          furthest = probe;
          break;
        }
      }
      const nextPt = raw[furthest];
      smoothed.push(nextPt);
      anchor = nextPt;
      idxCursor = furthest + 1;
    }
    return smoothed;
  }

  /**
   * A* triangle pathfinding + entry-aware portal clearance + strict LOS string pulling.
   * Returns smoothed waypoints in world space.
   */
  public findPath(
    start: THREE.Vector3,
    goal: THREE.Vector3,
    maxExpansions = 4000,
    areaMask = NAV_AREA_NORMAL,
    opts?: NavQueryOptions
  ): THREE.Vector3[] {
    if (this.isEmpty) return [goal.clone()];
    // Only fall back to coarse grid A* when NavMesh triangles are absent or extended/carved
    // by vacated openings or manual walkable overrides. Pure dynamic obstacles (e.g. chests/props
    // embedded in an indoor NavMesh) stay on exact triangle A* so narrow doorways stay passable.
    const requiresHybridGrid =
      this.tris.length === 0 ||
      this.vacatedOpenings.length > 0 ||
      this.hasManualWalkableCells ||
      this.hasManualBlockedCells ||
      this.hasBlockingWater;
    if (requiresHybridGrid) {
      return this.findPathOnHybridGrid(start, goal, Math.min(maxExpansions, 3500), areaMask, opts);
    }

    const startHit = this.sampleAt(start.x, start.z, start.y, areaMask, false, opts);
    const startSnap =
      this.findNearestTriangle(start.x, start.z, start.y, 4, areaMask, false, undefined, opts) ??
      this.findNearestTriangle(start.x, start.z, start.y, 10, areaMask, false, undefined, opts);
    const goalSnap =
      this.findNearestTriangle(goal.x, goal.z, goal.y, 6, areaMask, false, undefined, opts) ??
      this.findNearestTriangle(goal.x, goal.z, goal.y, 16, areaMask, false, undefined, opts);
    if (!startSnap || !goalSnap) return [];

    // When the player stands slightly off-mesh (e.g. inside a 3cm NPC collider edge),
    // plan and string-pull from the snapped walkable point so mouse walking recovers cleanly.
    const effectiveStart = startHit.inside ? start.clone() : startSnap.point.clone();
    const needsStartPrefix =
      !startHit.inside &&
      Math.hypot(effectiveStart.x - start.x, effectiveStart.z - start.z) > 0.05;
    const withPrefix = (pts: THREE.Vector3[]): THREE.Vector3[] => {
      if (!needsStartPrefix || pts.length === 0) return pts;
      const first = pts[0];
      if (Math.hypot(first.x - effectiveStart.x, first.z - effectiveStart.z) <= 0.12) return pts;
      return [effectiveStart.clone(), ...pts];
    };

    const endPt = goalSnap.point;
    if (this.hasLineOfSight(effectiveStart, endPt, areaMask, opts)) {
      return withPrefix([endPt]);
    }

    const hasActiveObstacles =
      this.obstacles.some((o) => o.active && o.carve) ||
      this.dynamicObstacles.some((o) => o.active && o.carve) ||
      (!opts?.ignoreCharacterObstacles && this.characterObstacles.length > 0);
    const startIdx = startSnap.triIdx;
    const goalIdx = goalSnap.triIdx;

    if (startIdx === goalIdx) {
      const clipped = this.maxWalkablePointAlongRay(effectiveStart, endPt, areaMask, opts);
      return clipped ? withPrefix([clipped]) : needsStartPrefix ? [effectiveStart] : [];
    }

    const gScore = new Map<number, number>([[startIdx, 0]]);
    const fScore = new Map<number, number>([
      [
        startIdx,
        Math.hypot(this.tris[startIdx].centX - endPt.x, this.tris[startIdx].centZ - endPt.z),
      ],
    ]);
    const entryPtMap = new Map<number, THREE.Vector3>([[startIdx, effectiveStart.clone()]]);
    const edgeViaMap = new Map<number, { crossPt: THREE.Vector3; viaPt: THREE.Vector3 | null }>();
    const cameFrom = new Map<number, number>();
    const closed = new Set<number>();

    // Binary min-heap on [fScore, triIdx]
    const heap: Array<[number, number]> = [[fScore.get(startIdx)!, startIdx]];
    const pushHeap = (item: [number, number]) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const popHeap = (): number => {
      const top = heap[0][1];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        while (true) {
          let smallest = i;
          const l = i * 2 + 1;
          const r = i * 2 + 2;
          if (l < heap.length && heap[l][0] < heap[smallest][0]) smallest = l;
          if (r < heap.length && heap[r][0] < heap[smallest][0]) smallest = r;
          if (smallest === i) break;
          [heap[i], heap[smallest]] = [heap[smallest], heap[i]];
          i = smallest;
        }
      }
      return top;
    };

    let reached = startIdx;
    let bestHeuristic = Math.hypot(
      this.tris[startIdx].centX - endPt.x,
      this.tris[startIdx].centZ - endPt.z
    );
    let expansions = 0;

    while (heap.length > 0 && expansions < maxExpansions) {
      const current = popHeap();
      if (closed.has(current)) continue;
      closed.add(current);
      expansions++;

      if (current === goalIdx) {
        reached = goalIdx;
        break;
      }

      const curTri = this.tris[current];
      const curH = Math.hypot(curTri.centX - endPt.x, curTri.centZ - endPt.z);
      if (curH < bestHeuristic) {
        bestHeuristic = curH;
        reached = current;
      }

      const curG = gScore.get(current) ?? Infinity;
      const curEntry = entryPtMap.get(current) ?? new THREE.Vector3(curTri.centX, curTri.centY, curTri.centZ);
      for (const nb of curTri.neighbors) {
        if (closed.has(nb)) continue;
        const nbTri = this.tris[nb];
        if (((1 << nbTri.area) & areaMask) === 0) continue;
        const crossing = this.pickPortalCrossing(
          current,
          nb,
          curEntry,
          endPt,
          opts,
          hasActiveObstacles
        );
        if (!crossing) continue;
        const step = crossing.viaPt
          ? Math.hypot(crossing.viaPt.x - curEntry.x, crossing.viaPt.z - curEntry.z) +
            Math.hypot(crossing.crossPt.x - crossing.viaPt.x, crossing.crossPt.z - crossing.viaPt.z)
          : Math.hypot(crossing.crossPt.x - curEntry.x, crossing.crossPt.z - curEntry.z);
        const tentG = curG + step;
        if (tentG < (gScore.get(nb) ?? Infinity)) {
          cameFrom.set(nb, current);
          gScore.set(nb, tentG);
          entryPtMap.set(nb, crossing.crossPt);
          edgeViaMap.set(nb, crossing);
          const h = Math.hypot(endPt.x - crossing.crossPt.x, endPt.z - crossing.crossPt.z);
          fScore.set(nb, tentG + h);
          pushHeap([tentG + h, nb]);
        }
      }
    }

    const triChain: number[] = [];
    let c: number | undefined = reached;
    while (c !== undefined && c !== startIdx) {
      triChain.push(c);
      c = cameFrom.get(c);
    }
    triChain.reverse();

    const rawWaypoints: THREE.Vector3[] = [];
    for (const ti of triChain) {
      const crossing = edgeViaMap.get(ti);
      if (crossing) {
        if (crossing.viaPt) rawWaypoints.push(crossing.viaPt.clone());
        rawWaypoints.push(crossing.crossPt.clone());
      } else {
        const t = this.tris[ti];
        if (!this.isBlockedByObstacle(t.centX, t.centZ, t.centY, DEFAULT_AGENT_RADIUS, opts)) {
          rawWaypoints.push(new THREE.Vector3(t.centX, t.centY, t.centZ));
        }
      }
    }

    if (reached === goalIdx) {
      rawWaypoints.push(endPt.clone());
    } else {
      // Disconnected / obstacle-blocked target: stop strictly within reachable component
      const stopAnchor = rawWaypoints.length > 0 ? rawWaypoints[rawWaypoints.length - 1] : effectiveStart;
      const clipped = this.maxWalkablePointAlongRay(stopAnchor, endPt, areaMask, opts);
      if (clipped) {
        rawWaypoints.push(clipped);
      } else {
        const cp = closestPointOnTriangleXZ(endPt.x, endPt.z, this.tris[reached]);
        if (
          !this.isBlockedByObstacle(cp.x, cp.z, cp.y, DEFAULT_AGENT_RADIUS, opts) &&
          this.isSegmentWalkable(stopAnchor.x, stopAnchor.z, stopAnchor.y, cp.x, cp.z, areaMask, 0.22, opts)
        ) {
          rawWaypoints.push(new THREE.Vector3(cp.x, cp.y, cp.z));
        }
      }
    }

    // String-pull / smooth redundant collinear waypoints using strict LOS
    const smoothed: THREE.Vector3[] = [];
    if (rawWaypoints.length > 0) {
      let anchor = effectiveStart.clone();
      let idxCursor = 0;
      while (idxCursor < rawWaypoints.length) {
        let furthest = -1;
        for (let probe = Math.min(rawWaypoints.length - 1, idxCursor + 24); probe >= idxCursor; probe--) {
          if (this.hasLineOfSight(anchor, rawWaypoints[probe], areaMask, opts)) {
            furthest = probe;
            break;
          }
        }
        if (furthest < 0) {
          // Obstacle cuts directly across the triangle interior — stop cleanly in front of the obstacle
          const clipped = this.maxWalkablePointAlongRay(anchor, rawWaypoints[idxCursor], areaMask, opts);
          if (clipped && Math.hypot(clipped.x - anchor.x, clipped.z - anchor.z) > 0.15) {
            smoothed.push(clipped);
          }
          break;
        }
        const nextPt = rawWaypoints[furthest];
        smoothed.push(nextPt);
        anchor = nextPt;
        idxCursor = furthest + 1;
      }
    }

    const triEndDist =
      smoothed.length > 0
        ? Math.hypot(
            smoothed[smoothed.length - 1].x - endPt.x,
            smoothed[smoothed.length - 1].z - endPt.z
          )
        : Math.hypot(effectiveStart.x - endPt.x, effectiveStart.z - endPt.z);

    // Hybrid grid fallback for very tight doorways or NPC-pinched triangles where triangle A* stalls
    if (
      (smoothed.length === 0 || reached !== goalIdx || triEndDist > 1.0) &&
      Math.hypot(effectiveStart.x - endPt.x, effectiveStart.z - endPt.z) > 0.4
    ) {
      const gridPath = this.findPathOnHybridGrid(
        effectiveStart,
        endPt,
        Math.min(maxExpansions, 2500),
        areaMask,
        opts
      );
      if (gridPath.length > 0) {
        const gridEnd = gridPath[gridPath.length - 1];
        const gridEndDist = Math.hypot(gridEnd.x - endPt.x, gridEnd.z - endPt.z);
        if (smoothed.length === 0 || gridEndDist + 0.35 < triEndDist) {
          return withPrefix(gridPath);
        }
      }
    }

    return withPrefix(smoothed);
  }
}
