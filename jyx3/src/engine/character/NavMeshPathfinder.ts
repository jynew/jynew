import * as THREE from 'three';

export const NAV_AREA_NORMAL = (1 << 0) | (1 << 2);
export const NAV_AREA_WATER = (1 << 2) | (1 << 3);
export const NAV_AREA_SECRET = (1 << 0) | (1 << 2) | (1 << 4);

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

export class NavMeshPathfinder {
  public readonly cellSize: number;
  public readonly tris: NavTriangle[] = [];
  private readonly grid = new Map<string, number[]>();

  constructor(
    nav: { vertices: number[]; indices: number[]; areas?: number[] } | null,
    cellSize = 8
  ) {
    this.cellSize = cellSize;
    if (!nav || !nav.vertices?.length || !nav.indices?.length) return;

    const v = nav.vertices;
    const idx = nav.indices;
    const areas = nav.areas;
    const edgeOwners = new Map<string, number>();

    // Quantize vertices to 2cm grid so shared seams match robustly
    const vertKey = (vx: number, vz: number) =>
      `${Math.round(vx * 50)},${Math.round(vz * 50)}`;

    for (let i = 0; i + 2 < idx.length; i += 3) {
      const i0 = idx[i] * 3;
      const i1 = idx[i + 1] * 3;
      const i2 = idx[i + 2] * 3;
      if (i0 + 2 >= v.length || i1 + 2 >= v.length || i2 + 2 >= v.length) continue;

      const ax = v[i0], ay = v[i0 + 1], az = v[i0 + 2];
      const bx = v[i1], by = v[i1 + 1], bz = v[i1 + 2];
      const cx = v[i2], cy = v[i2 + 1], cz = v[i2 + 2];

      const triIdx = this.tris.length;
      const minX = Math.min(ax, bx, cx) - 0.15;
      const maxX = Math.max(ax, bx, cx) + 0.15;
      const minZ = Math.min(az, bz, cz) - 0.15;
      const maxZ = Math.max(az, bz, cz) + 0.15;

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
      const edges: Array<[string, string]> = [
        [ka, kb],
        [kb, kc],
        [kc, ka],
      ];
      for (const [u, w] of edges) {
        if (u === w) continue;
        const ek = u < w ? `${u}|${w}` : `${w}|${u}`;
        const prev = edgeOwners.get(ek);
        if (prev === undefined) {
          edgeOwners.set(ek, triIdx);
        } else if (prev !== triIdx) {
          if (!tri.neighbors.includes(prev)) tri.neighbors.push(prev);
          const prevTri = this.tris[prev];
          if (!prevTri.neighbors.includes(triIdx)) prevTri.neighbors.push(triIdx);
        }
      }
    }
  }

  public get isEmpty(): boolean {
    return this.tris.length === 0;
  }

  public sampleAt(
    x: number,
    z: number,
    refY?: number,
    areaMask = NAV_AREA_NORMAL
  ): { inside: boolean; y: number; triIdx: number } {
    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    const candidateIds = this.grid.get(`${gx},${gz}`);
    if (!candidateIds || candidateIds.length === 0) {
      return { inside: false, y: refY ?? 0, triIdx: -1 };
    }

    let bestDist = Infinity;
    let bestY = refY ?? 0;
    let bestTri = -1;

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

      if (u >= -0.04 && v >= -0.04 && u + v <= 1.08) {
        const y = t.ay + u * (t.cy - t.ay) + v * (t.by - t.ay);
        const dy = refY !== undefined ? Math.abs(y - refY) : 0;
        if (bestTri < 0 || dy < bestDist) {
          bestDist = dy;
          bestY = y;
          bestTri = ti;
        }
      }
    }

    return { inside: bestTri >= 0, y: bestY, triIdx: bestTri };
  }

  public findNearestTriangle(
    x: number,
    z: number,
    refY?: number,
    maxCellsRadius = 3,
    areaMask = NAV_AREA_NORMAL
  ): { triIdx: number; point: THREE.Vector3 } | null {
    const direct = this.sampleAt(x, z, refY, areaMask);
    if (direct.inside) {
      return { triIdx: direct.triIdx, point: new THREE.Vector3(x, direct.y, z) };
    }

    const cgx = Math.floor(x / this.cellSize);
    const cgz = Math.floor(z / this.cellSize);
    let bestTri = -1;
    let bestD2 = Infinity;

    for (let dx = -maxCellsRadius; dx <= maxCellsRadius; dx++) {
      for (let dz = -maxCellsRadius; dz <= maxCellsRadius; dz++) {
        const ids = this.grid.get(`${cgx + dx},${cgz + dz}`);
        if (!ids) continue;
        for (const ti of ids) {
          const t = this.tris[ti];
          if (((1 << t.area) & areaMask) === 0) continue;
          const d2 =
            (t.centX - x) * (t.centX - x) +
            (t.centZ - z) * (t.centZ - z) +
            (refY !== undefined ? Math.abs(t.centY - refY) * 4 : 0);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestTri = ti;
          }
        }
      }
    }

    if (bestTri < 0) return null;
    const t = this.tris[bestTri];
    return { triIdx: bestTri, point: new THREE.Vector3(t.centX, t.centY, t.centZ) };
  }

  public samplePosition(
    pos: { x: number; y: number; z: number },
    maxDistance = 2.5,
    areaMask = NAV_AREA_NORMAL
  ): { x: number; y: number; z: number; area: number } | null {
    const direct = this.sampleAt(pos.x, pos.z, pos.y, areaMask);
    if (direct.inside) {
      return { x: pos.x, y: direct.y, z: pos.z, area: this.tris[direct.triIdx].area };
    }
    const maxR = Math.max(1, Math.ceil(maxDistance / this.cellSize) + 1);
    const nearest = this.findNearestTriangle(pos.x, pos.z, pos.y, maxR, areaMask);
    if (!nearest) return null;
    const dist = Math.hypot(nearest.point.x - pos.x, nearest.point.z - pos.z);
    if (dist > maxDistance) return null;
    return {
      x: nearest.point.x,
      y: nearest.point.y,
      z: nearest.point.z,
      area: this.tris[nearest.triIdx].area,
    };
  }

  /**
   * Line-of-sight walkability test across navmesh triangles (string-pulling helper).
   */
  public hasLineOfSight(a: THREE.Vector3, b: THREE.Vector3, areaMask = NAV_AREA_NORMAL): boolean {
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(dist / 0.45));
    let curY = a.y;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = a.x + (b.x - a.x) * t;
      const sz = a.z + (b.z - a.z) * t;
      const hit = this.sampleAt(sx, sz, curY, areaMask);
      if (!hit.inside || Math.abs(hit.y - curY) > 1.8) return false;
      curY = hit.y;
    }
    return true;
  }

  /**
   * A* triangle pathfinding + greedy LOS string pulling. Returns smoothed waypoints in world space.
   */
  public findPath(
    start: THREE.Vector3,
    goal: THREE.Vector3,
    maxExpansions = 4000,
    areaMask = NAV_AREA_NORMAL
  ): THREE.Vector3[] {
    if (this.tris.length === 0) return [goal.clone()];

    const startSnap = this.findNearestTriangle(start.x, start.z, start.y, 3, areaMask);
    const goalSnap = this.findNearestTriangle(goal.x, goal.z, goal.y, 3, areaMask);
    if (!startSnap || !goalSnap) return [goal.clone()];

    const endPt = goalSnap.point;
    if (startSnap.triIdx === goalSnap.triIdx || this.hasLineOfSight(start, endPt, areaMask)) {
      return [endPt];
    }

    const startIdx = startSnap.triIdx;
    const goalIdx = goalSnap.triIdx;
    const gScore = new Map<number, number>([[startIdx, 0]]);
    const fScore = new Map<number, number>([
      [
        startIdx,
        Math.hypot(this.tris[startIdx].centX - endPt.x, this.tris[startIdx].centZ - endPt.z),
      ],
    ]);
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
    let bestHeuristic = Infinity;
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
      for (const nb of curTri.neighbors) {
        if (closed.has(nb)) continue;
        const nbTri = this.tris[nb];
        if (((1 << nbTri.area) & areaMask) === 0) continue;
        const step = Math.hypot(nbTri.centX - curTri.centX, nbTri.centZ - curTri.centZ);
        const tentG = curG + step;
        if (tentG < (gScore.get(nb) ?? Infinity)) {
          cameFrom.set(nb, current);
          gScore.set(nb, tentG);
          const h = Math.hypot(nbTri.centX - endPt.x, nbTri.centZ - endPt.z);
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
      const t = this.tris[ti];
      rawWaypoints.push(new THREE.Vector3(t.centX, t.centY, t.centZ));
    }
    if (reached === goalIdx || rawWaypoints.length === 0) {
      rawWaypoints.push(endPt.clone());
    }

    // String-pull / smooth redundant collinear triangle centers using LOS
    const smoothed: THREE.Vector3[] = [];
    let anchor = start.clone();
    let idxCursor = 0;
    while (idxCursor < rawWaypoints.length) {
      let furthest = idxCursor;
      for (let probe = Math.min(rawWaypoints.length - 1, idxCursor + 12); probe > idxCursor; probe--) {
        if (this.hasLineOfSight(anchor, rawWaypoints[probe], areaMask)) {
          furthest = probe;
          break;
        }
      }
      const nextPt = rawWaypoints[furthest];
      smoothed.push(nextPt);
      anchor = nextPt;
      idxCursor = furthest + 1;
    }

    return smoothed;
  }
}
