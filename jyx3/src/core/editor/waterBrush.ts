/**
 * Pure TypeScript interactive water body painting, riverbed carving & walkability
 * query engine (#1550). Zero Three.js / DOM dependencies — safe for `src/core/` and tests.
 */

import type {
  SceneWaterConfig,
  TerrainBounds,
  TerrainEditConfig,
} from '../schema/modSchema';

export type WaterBrushMode = 'off' | 'paint' | 'level' | 'erase';
export type WaterElevationMode = 'auto_surface' | 'fixed' | 'follow_slope';

export interface WaterBrushStrokeInput {
  mode: Exclude<WaterBrushMode, 'off'>;
  worldX: number;
  worldZ: number;
  radius: number;
  /** Target water surface elevation in world meters (for `auto_surface` and `fixed` modes). */
  waterLevelY: number;
  elevationMode?: WaterElevationMode;
  /** Automatically depress the terrain riverbed beneath painted water cells. */
  autoCarve?: boolean;
  /** Riverbed depression depth below water surface in meters (0.2..6.0). */
  carveDepth?: number;
  /** Softly paint sandy shoreline around the painted water perimeter. */
  paintBankSand?: boolean;
  /** When erasing water, smoothly lift negative carved riverbed deltas back toward 0. */
  restoreTerrainOnErase?: boolean;
  /** Optional sampler returning the current uncarved/base terrain elevation at `(x, z)`. */
  sampleBaseTerrainY?: (x: number, z: number) => number | null;
}

export interface WaterBrushStrokeResult {
  changed: boolean;
  waterChanged: boolean;
  terrainChanged: boolean;
  terrainHeightChanged: boolean;
  terrainSplatChanged: boolean;
  affectedCells: number;
  dirtyRect?: { minX: number; maxX: number; minZ: number; maxZ: number };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function cellKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

export function getEffectiveWaterBounds(water: SceneWaterConfig): TerrainBounds {
  return (
    water.bounds ?? {
      minX: -32,
      maxX: 32,
      minZ: -32,
      maxZ: 32,
    }
  );
}

export function createDefaultWaterConfig(
  bounds: TerrainBounds,
  gridSize = 64
): SceneWaterConfig {
  return {
    gridSize,
    bounds: {
      minX: Number(bounds.minX.toFixed(3)),
      maxX: Number(bounds.maxX.toFixed(3)),
      minZ: Number(bounds.minZ.toFixed(3)),
      maxZ: Number(bounds.maxZ.toFixed(3)),
    },
    cells: {},
    deepColor: '#143c5e',
    shallowColor: '#3c8ca8',
    opacity: 0.84,
    waveScale: 1.0,
    blockWalkable: true,
  };
}

export function cloneWaterConfig(
  water?: SceneWaterConfig | null
): SceneWaterConfig | null {
  if (!water) return null;
  return {
    gridSize: water.gridSize ?? 64,
    bounds: water.bounds ? { ...water.bounds } : undefined,
    cells: { ...(water.cells ?? {}) },
    deepColor: water.deepColor ?? '#143c5e',
    shallowColor: water.shallowColor ?? '#3c8ca8',
    opacity: water.opacity ?? 0.84,
    waveScale: water.waveScale ?? 1.0,
    blockWalkable: water.blockWalkable ?? true,
  };
}

export function countPaintedWaterCells(water?: SceneWaterConfig | null): number {
  if (!water?.cells) return 0;
  let n = 0;
  for (const _ in water.cells) n++;
  return n;
}

export function hasAnyPaintedWater(water?: SceneWaterConfig | null): boolean {
  if (!water?.cells) return false;
  for (const _ in water.cells) return true;
  return false;
}

/**
 * Samples the painted water surface height at `(worldX, worldZ)` if inside a painted water body.
 * Returns `null` when outside all painted water cells.
 */
export function samplePaintedWaterHeight(
  water: SceneWaterConfig | null | undefined,
  worldX: number,
  worldZ: number
): number | null {
  if (!water?.cells || !hasAnyPaintedWater(water)) return null;
  const b = getEffectiveWaterBounds(water);
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  if (spanX <= 1e-4 || spanZ <= 1e-4) return null;

  const u = (worldX - b.minX) / spanX;
  const v = (worldZ - b.minZ) / spanZ;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;

  const N = water.gridSize ?? 64;
  const fx = u * N;
  const fz = v * N;
  const gx = clamp(Math.round(fx), 0, N);
  const gz = clamp(Math.round(fz), 0, N);

  const direct = water.cells[cellKey(gx, gz)];
  if (direct !== undefined) return direct;

  // Check containing quad corners so interior points between painted grid vertices count cleanly
  const x0 = clamp(Math.floor(fx), 0, N);
  const z0 = clamp(Math.floor(fz), 0, N);
  const x1 = clamp(x0 + 1, 0, N);
  const z1 = clamp(z0 + 1, 0, N);
  const c00 = water.cells[cellKey(x0, z0)];
  const c10 = water.cells[cellKey(x1, z0)];
  const c01 = water.cells[cellKey(x0, z1)];
  const c11 = water.cells[cellKey(x1, z1)];

  let present = 0;
  let sum = 0;
  if (c00 !== undefined) { present++; sum += c00; }
  if (c10 !== undefined) { present++; sum += c10; }
  if (c01 !== undefined) { present++; sum += c01; }
  if (c11 !== undefined) { present++; sum += c11; }
  if (present >= 2) {
    return sum / present;
  }
  return null;
}

/**
 * Returns true if `(worldX, worldZ)` falls inside a walkable-blocking painted water body.
 */
export function isPointInPaintedWater(
  water: SceneWaterConfig | null | undefined,
  worldX: number,
  worldZ: number
): boolean {
  if (!water || water.blockWalkable === false) return false;
  return samplePaintedWaterHeight(water, worldX, worldZ) !== null;
}

/**
 * Applies a single interactive water brush stroke to `water` (and optionally carves the riverbed
 * and paints sandy banks into `terrainEdits`, mutating both in place).
 */
export function applyWaterBrushStroke(
  water: SceneWaterConfig,
  terrainEdits: TerrainEditConfig | null,
  input: WaterBrushStrokeInput
): WaterBrushStrokeResult {
  const b = getEffectiveWaterBounds(water);
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  if (spanX <= 1e-4 || spanZ <= 1e-4) {
    return {
      changed: false,
      waterChanged: false,
      terrainChanged: false,
      terrainHeightChanged: false,
      terrainSplatChanged: false,
      affectedCells: 0,
    };
  }

  const N = water.gridSize ?? 64;
  const radius = clamp(input.radius, 0.8, 24);
  const bankRadius = input.paintBankSand && input.mode === 'paint' ? radius * 1.38 : radius;
  const stepX = spanX / N;
  const stepZ = spanZ / N;

  const minGx = clamp(Math.floor((input.worldX - bankRadius - b.minX) / stepX), 0, N);
  const maxGx = clamp(Math.ceil((input.worldX + bankRadius - b.minX) / stepX), 0, N);
  const minGz = clamp(Math.floor((input.worldZ - bankRadius - b.minZ) / stepZ), 0, N);
  const maxGz = clamp(Math.ceil((input.worldZ + bankRadius - b.minZ) / stepZ), 0, N);

  if (minGx > maxGx || minGz > maxGz) {
    return {
      changed: false,
      waterChanged: false,
      terrainChanged: false,
      terrainHeightChanged: false,
      terrainSplatChanged: false,
      affectedCells: 0,
    };
  }

  const elevMode: WaterElevationMode = input.elevationMode ?? 'auto_surface';
  const autoCarve = input.autoCarve ?? true;
  const carveDepth = clamp(input.carveDepth ?? 1.2, 0.2, 6.0);
  const paintBankSand = input.paintBankSand ?? true;
  const restoreTerrainOnErase = input.restoreTerrainOnErase ?? true;

  let waterChanged = false;
  let terrainHeightChanged = false;
  let terrainSplatChanged = false;
  let affectedCells = 0;

  const canModifyTerrain =
    terrainEdits !== null &&
    terrainEdits.gridSize === N &&
    Boolean(terrainEdits.heightDeltas) &&
    Boolean(terrainEdits.splatWeights);

  for (let gz = minGz; gz <= maxGz; gz++) {
    const cz = b.minZ + gz * stepZ;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cx = b.minX + gx * stepX;
      const dist = Math.hypot(cx - input.worldX, cz - input.worldZ);
      if (dist > bankRadius) continue;

      const key = cellKey(gx, gz);
      const insideWaterDisk = dist <= radius;

      if (input.mode === 'paint') {
        if (insideWaterDisk) {
          affectedCells++;
          const baseTerrainY = input.sampleBaseTerrainY?.(cx, cz);
          const targetWaterY = Number(
            (
              elevMode === 'follow_slope' && baseTerrainY !== null && baseTerrainY !== undefined
                ? baseTerrainY - 0.12
                : input.waterLevelY
            ).toFixed(3)
          );

          if (water.cells[key] !== targetWaterY) {
            water.cells[key] = targetWaterY;
            waterChanged = true;
          }

          if (autoCarve && canModifyTerrain && terrainEdits) {
            const norm = dist / radius;
            const bankT = clamp(1 - norm, 0, 1);
            // Smooth dish-shaped riverbed depression (deepest in center, tapering at edge)
            const dish = Math.pow(0.5 * (1 - Math.cos(Math.PI * bankT)), 0.7);
            const desiredDepth = Math.max(0.18, carveDepth * dish);
            const prevDelta = terrainEdits.heightDeltas[key] ?? 0;

            let targetDelta: number;
            if (baseTerrainY !== null && baseTerrainY !== undefined) {
              // Ensure actual terrain surface sits at least `desiredDepth` below `targetWaterY`
              const uncarvedY = baseTerrainY - prevDelta;
              const desiredBedY = targetWaterY - desiredDepth;
              targetDelta = Math.min(prevDelta, desiredBedY - uncarvedY);
            } else {
              targetDelta = Math.min(prevDelta, -desiredDepth);
            }

            const clampedDelta = Number(clamp(targetDelta, -16, 24).toFixed(3));
            if (clampedDelta < prevDelta - 0.004) {
              terrainEdits.heightDeltas[key] = clampedDelta;
              terrainHeightChanged = true;
            }
          }
        }

        // Paint sandy shoreline band around edge and inside shallow rim
        if (paintBankSand && canModifyTerrain && terrainEdits && dist >= radius * 0.62) {
          const rimT = 1 - Math.abs(dist - radius * 0.98) / (radius * 0.42);
          const sandAdd = clamp(rimT, 0, 1) * 0.55;
          if (sandAdd >= 0.04) {
            const cur = { ...(terrainEdits.splatWeights[key] ?? {}) };
            const prevSand = cur.sand ?? 0;
            const nextSand = Number(Math.min(0.85, Math.max(prevSand, sandAdd)).toFixed(3));
            if (nextSand > prevSand + 0.01) {
              cur.sand = nextSand;
              terrainEdits.splatWeights[key] = cur;
              terrainSplatChanged = true;
            }
          }
        }
      } else if (input.mode === 'level') {
        if (!insideWaterDisk) continue;
        if (!(key in water.cells)) continue;
        affectedCells++;
        const prevY = water.cells[key];
        const falloff = 0.5 * (1 + Math.cos(Math.PI * (dist / radius)));
        const nextY = Number((prevY + (input.waterLevelY - prevY) * clamp(0.65 * falloff, 0.25, 1)).toFixed(3));
        if (Math.abs(nextY - prevY) > 0.003) {
          water.cells[key] = nextY;
          waterChanged = true;
        }
      } else if (input.mode === 'erase') {
        if (!insideWaterDisk) continue;
        affectedCells++;
        if (key in water.cells) {
          delete water.cells[key];
          waterChanged = true;
        }
        if (restoreTerrainOnErase && canModifyTerrain && terrainEdits && key in terrainEdits.heightDeltas) {
          const prev = terrainEdits.heightDeltas[key];
          if (prev < 0) {
            const falloff = 0.5 * (1 + Math.cos(Math.PI * (dist / radius)));
            const nextH = Number((prev * (1 - clamp(0.8 * falloff, 0.25, 1))).toFixed(3));
            if (Math.abs(nextH) < 0.03) {
              delete terrainEdits.heightDeltas[key];
            } else {
              terrainEdits.heightDeltas[key] = nextH;
            }
            terrainHeightChanged = true;
          }
        }
      }
    }
  }

  const terrainChanged = terrainHeightChanged || terrainSplatChanged;
  const changed = waterChanged || terrainChanged;
  return {
    changed,
    waterChanged,
    terrainChanged,
    terrainHeightChanged,
    terrainSplatChanged,
    affectedCells,
    dirtyRect: changed
      ? {
          minX: input.worldX - bankRadius - stepX * 2,
          maxX: input.worldX + bankRadius + stepX * 2,
          minZ: input.worldZ - bankRadius - stepZ * 2,
          maxZ: input.worldZ + bankRadius + stepZ * 2,
        }
      : undefined,
  };
}
