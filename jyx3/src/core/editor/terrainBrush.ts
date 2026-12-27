/**
 * Pure TypeScript 3D terrain sculpting & multi-layer splat-blending brush engine.
 * Zero Three.js / DOM dependencies — safe for `src/core/` and Vitest unit tests.
 */

import type {
  TerrainBounds,
  TerrainEditConfig,
  TerrainPaintLayerId,
} from '../schema/modSchema';

export type TerrainBrushMode =
  | 'off'
  | 'raise'
  | 'lower'
  | 'flatten'
  | 'smooth'
  | 'paint'
  | 'blend'
  | 'erase';

export const TERRAIN_LAYERS: Array<{
  id: TerrainPaintLayerId;
  label: string;
  swatch: string;
  desc: string;
}> = [
  { id: 'grass', label: '青草地', swatch: '#4d7c4f', desc: '葱郁林野草皮' },
  { id: 'dirt', label: '黄土路', swatch: '#8c6b48', desc: '官道泥土与细砾' },
  { id: 'stone', label: '青石板', swatch: '#6c757d', desc: '庭院青石方砖' },
  { id: 'sand', label: '河滩沙', swatch: '#c9ad78', desc: '溪畔细沙浅滩' },
  { id: 'rock', label: '山岩碎石', swatch: '#57534e', desc: '陡坡山石与页岩' },
  { id: 'snow', label: '积雪', swatch: '#dbe7f0', desc: '高山松林白雪' },
];

export const TERRAIN_LAYER_IDS: TerrainPaintLayerId[] = TERRAIN_LAYERS.map((l) => l.id);

export interface TerrainBrushStrokeInput {
  mode: Exclude<TerrainBrushMode, 'off'>;
  worldX: number;
  worldZ: number;
  radius: number;
  /** Brush intensity 0.05..1.0 */
  strength: number;
  /** Active surface layer when mode === 'paint' */
  layer?: TerrainPaintLayerId;
  /** Target height delta when mode === 'flatten' */
  flattenTargetDelta?: number;
}

export function createDefaultTerrainEdits(
  bounds: TerrainBounds,
  gridSize = 64
): TerrainEditConfig {
  return {
    gridSize,
    bounds: {
      minX: Number(bounds.minX.toFixed(3)),
      maxX: Number(bounds.maxX.toFixed(3)),
      minZ: Number(bounds.minZ.toFixed(3)),
      maxZ: Number(bounds.maxZ.toFixed(3)),
    },
    heightDeltas: {},
    splatWeights: {},
    tileRepeat: 10,
  };
}

function hasOwnEntries(obj: Record<string, unknown> | undefined | null): boolean {
  if (!obj) return false;
  for (const _ in obj) return true;
  return false;
}

export function hasAnyTerrainEdits(edits?: TerrainEditConfig | null): boolean {
  if (!edits) return false;
  return hasOwnEntries(edits.heightDeltas) || hasOwnEntries(edits.splatWeights);
}

function terrainKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function getEffectiveBounds(edits: TerrainEditConfig): TerrainBounds {
  return (
    edits.bounds ?? {
      minX: -32,
      maxX: 32,
      minZ: -32,
      maxZ: 32,
    }
  );
}

/**
 * Builds a dense `(gridSize + 1) x (gridSize + 1)` Float32Array height-delta table for O(1)
 * zero-allocation bilinear sampling across tens of thousands of terrain mesh vertices.
 */
export function buildTerrainHeightDeltaGrid(edits: TerrainEditConfig): {
  gridSize: number;
  stride: number;
  values: Float32Array;
  bounds: TerrainBounds;
  hasAny: boolean;
} {
  const N = edits.gridSize;
  const stride = N + 1;
  const values = new Float32Array(stride * stride);
  const deltas = edits.heightDeltas;
  let hasAny = false;
  if (deltas) {
    for (const key in deltas) {
      const val = deltas[key];
      if (!val) continue;
      const comma = key.indexOf(',');
      if (comma <= 0) continue;
      const gx = Number(key.slice(0, comma));
      const gz = Number(key.slice(comma + 1));
      if (gx >= 0 && gx <= N && gz >= 0 && gz <= N) {
        values[gz * stride + gx] = val;
        hasAny = true;
      }
    }
  }
  return {
    gridSize: N,
    stride,
    values,
    bounds: getEffectiveBounds(edits),
    hasAny,
  };
}

/** O(1) zero-allocation bilinear height delta sampler backed by `buildTerrainHeightDeltaGrid`. */
export function sampleTerrainHeightDeltaFast(
  grid: ReturnType<typeof buildTerrainHeightDeltaGrid>,
  worldX: number,
  worldZ: number
): number {
  if (!grid.hasAny) return 0;
  const b = grid.bounds;
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  if (spanX <= 1e-4 || spanZ <= 1e-4) return 0;
  const u = (worldX - b.minX) / spanX;
  const v = (worldZ - b.minZ) / spanZ;
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0;

  const N = grid.gridSize;
  const stride = grid.stride;
  const fx = u * N;
  const fz = v * N;
  const x0 = fx <= 0 ? 0 : fx >= N ? N : fx | 0;
  const z0 = fz <= 0 ? 0 : fz >= N ? N : fz | 0;
  const x1 = x0 < N ? x0 + 1 : N;
  const z1 = z0 < N ? z0 + 1 : N;
  const tx = fx - x0;
  const tz = fz - z0;

  const vals = grid.values;
  const r0 = z0 * stride;
  const r1 = z1 * stride;
  const h0 = vals[r0 + x0] * (1 - tx) + vals[r0 + x1] * tx;
  const h1 = vals[r1 + x0] * (1 - tx) + vals[r1 + x1] * tx;
  return h0 * (1 - tz) + h1 * tz;
}

/**
 * Bilinearly samples height delta (in meters) at world `(x, z)` from `edits.heightDeltas`.
 */
export function sampleTerrainHeightDelta(
  edits: TerrainEditConfig,
  worldX: number,
  worldZ: number
): number {
  const deltas = edits.heightDeltas;
  if (!hasOwnEntries(deltas)) return 0;
  const b = getEffectiveBounds(edits);
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  if (spanX <= 1e-4 || spanZ <= 1e-4) return 0;

  const u = (worldX - b.minX) / spanX;
  const v = (worldZ - b.minZ) / spanZ;
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0;

  const N = edits.gridSize;
  const fx = u * N;
  const fz = v * N;
  const x0 = clamp(Math.floor(fx), 0, N);
  const z0 = clamp(Math.floor(fz), 0, N);
  const x1 = clamp(x0 + 1, 0, N);
  const z1 = clamp(z0 + 1, 0, N);
  const tx = fx - x0;
  const tz = fz - z0;

  const h00 = deltas[terrainKey(x0, z0)] ?? 0;
  const h10 = deltas[terrainKey(x1, z0)] ?? 0;
  const h01 = deltas[terrainKey(x0, z1)] ?? 0;
  const h11 = deltas[terrainKey(x1, z1)] ?? 0;

  const h0 = h00 * (1 - tx) + h10 * tx;
  const h1 = h01 * (1 - tx) + h11 * tx;
  return h0 * (1 - tz) + h1 * tz;
}

/**
 * Applies a single interactive brush stamp into `edits` (mutating `edits` in place).
 * Returns whether any cell changed and the count of touched cells.
 */
export function applyTerrainBrushStroke(
  edits: TerrainEditConfig,
  input: TerrainBrushStrokeInput
): {
  changed: boolean;
  heightChanged: boolean;
  splatChanged: boolean;
  affectedCells: number;
  dirtyRect?: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const b = getEffectiveBounds(edits);
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  if (spanX <= 1e-4 || spanZ <= 1e-4) {
    return { changed: false, heightChanged: false, splatChanged: false, affectedCells: 0 };
  }

  const N = edits.gridSize;
  const radius = Math.max(0.6, Math.min(24, input.radius));
  const strength = clamp(input.strength, 0.05, 1.0);
  const stepX = spanX / N;
  const stepZ = spanZ / N;

  const minGx = clamp(Math.floor((input.worldX - radius - b.minX) / stepX), 0, N);
  const maxGx = clamp(Math.ceil((input.worldX + radius - b.minX) / stepX), 0, N);
  const minGz = clamp(Math.floor((input.worldZ - radius - b.minZ) / stepZ), 0, N);
  const maxGz = clamp(Math.ceil((input.worldZ + radius - b.minZ) / stepZ), 0, N);

  if (minGx > maxGx || minGz > maxGz) {
    return { changed: false, heightChanged: false, splatChanged: false, affectedCells: 0 };
  }

  // Snapshot neighborhoods for filter brushes (`smooth` / `blend`) so strokes are symmetric
  const prevHeights =
    input.mode === 'smooth' ? { ...edits.heightDeltas } : null;
  const prevSplats =
    input.mode === 'blend'
      ? Object.fromEntries(
          Object.entries(edits.splatWeights).map(([k, w]) => [k, { ...w }])
        )
      : null;

  const flattenTarget =
    input.mode === 'flatten'
      ? (input.flattenTargetDelta ??
        sampleTerrainHeightDelta(edits, input.worldX, input.worldZ))
      : 0;
  const activeLayer: TerrainPaintLayerId = input.layer ?? 'grass';

  let changed = false;
  let heightChanged = false;
  let splatChanged = false;
  let affectedCells = 0;

  for (let gz = minGz; gz <= maxGz; gz++) {
    const cz = b.minZ + gz * stepZ;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cx = b.minX + gx * stepX;
      const dist = Math.hypot(cx - input.worldX, cz - input.worldZ);
      if (dist > radius) continue;

      // Smooth cosine dome falloff (1.0 at center -> 0.0 at edge)
      const falloff = 0.5 * (1 + Math.cos(Math.PI * (dist / radius)));
      if (falloff <= 1e-4) continue;

      const key = terrainKey(gx, gz);
      affectedCells++;

      if (input.mode === 'raise' || input.mode === 'lower') {
        const sign = input.mode === 'raise' ? 1 : -1;
        const deltaStep = sign * strength * 0.42 * falloff;
        const prev = edits.heightDeltas[key] ?? 0;
        const next = Number(clamp(prev + deltaStep, -16, 24).toFixed(3));
        if (Math.abs(next) < 0.005) {
          if (key in edits.heightDeltas) {
            delete edits.heightDeltas[key];
            changed = true;
            heightChanged = true;
          }
        } else if (next !== prev) {
          edits.heightDeltas[key] = next;
          changed = true;
          heightChanged = true;
        }
      } else if (input.mode === 'flatten') {
        const prev = edits.heightDeltas[key] ?? 0;
        const alpha = clamp(strength * 0.55 * falloff, 0, 1);
        const next = Number(clamp(prev + (flattenTarget - prev) * alpha, -16, 24).toFixed(3));
        if (Math.abs(next) < 0.005) {
          if (key in edits.heightDeltas) {
            delete edits.heightDeltas[key];
            changed = true;
            heightChanged = true;
          }
        } else if (next !== prev) {
          edits.heightDeltas[key] = next;
          changed = true;
          heightChanged = true;
        }
      } else if (input.mode === 'smooth' && prevHeights) {
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            const nz = gz + dz;
            if (nx < 0 || nx > N || nz < 0 || nz > N) continue;
            const w = dx === 0 && dz === 0 ? 2 : 1;
            sum += (prevHeights[terrainKey(nx, nz)] ?? 0) * w;
            cnt += w;
          }
        }
        const avg = cnt > 0 ? sum / cnt : 0;
        const prev = prevHeights[key] ?? 0;
        const alpha = clamp(strength * 0.65 * falloff, 0, 1);
        const next = Number(clamp(prev + (avg - prev) * alpha, -16, 24).toFixed(3));
        if (Math.abs(next) < 0.005) {
          if (key in edits.heightDeltas) {
            delete edits.heightDeltas[key];
            changed = true;
            heightChanged = true;
          }
        } else if (next !== prev) {
          edits.heightDeltas[key] = next;
          changed = true;
          heightChanged = true;
        }
      } else if (input.mode === 'paint') {
        const cur = { ...(edits.splatWeights[key] ?? {}) };
        const addAmount = strength * 0.65 * falloff;
        // Blend other layers softly downward while boosting activeLayer
        for (const lid of TERRAIN_LAYER_IDS) {
          if (lid === activeLayer) continue;
          const v = cur[lid] ?? 0;
          if (v > 0) {
            cur[lid] = v * (1 - addAmount * 0.65);
          }
        }
        cur[activeLayer] = Math.min(1, (cur[activeLayer] ?? 0) + addAmount);

        // Normalize only if total exceeds 1.0 (keeping total <= 1.0 allows smooth blend over original ground!)
        let sum = 0;
        for (const lid of TERRAIN_LAYER_IDS) sum += cur[lid] ?? 0;
        if (sum > 1) {
          for (const lid of TERRAIN_LAYER_IDS) {
            if (cur[lid]) cur[lid] = cur[lid] / sum;
          }
        }

        const cleaned: Record<string, number> = {};
        for (const lid of TERRAIN_LAYER_IDS) {
          const rounded = Number((cur[lid] ?? 0).toFixed(3));
          if (rounded >= 0.01) cleaned[lid] = rounded;
        }
        if (Object.keys(cleaned).length > 0) {
          edits.splatWeights[key] = cleaned;
          changed = true;
          splatChanged = true;
        }
      } else if (input.mode === 'blend' && prevSplats) {
        const alpha = clamp(strength * 0.7 * falloff, 0, 1);
        const cur = prevSplats[key] ?? {};
        const next: Record<string, number> = {};
        for (const lid of TERRAIN_LAYER_IDS) {
          let sum = 0;
          let cnt = 0;
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = gx + dx;
              const nz = gz + dz;
              if (nx < 0 || nx > N || nz < 0 || nz > N) continue;
              const w = dx === 0 && dz === 0 ? 2 : 1;
              sum += (prevSplats[terrainKey(nx, nz)]?.[lid] ?? 0) * w;
              cnt += w;
            }
          }
          const avg = cnt > 0 ? sum / cnt : 0;
          const prevVal = cur[lid] ?? 0;
          const blended = Number((prevVal + (avg - prevVal) * alpha).toFixed(3));
          if (blended >= 0.01) next[lid] = blended;
        }
        if (Object.keys(next).length > 0) {
          edits.splatWeights[key] = next;
          changed = true;
          splatChanged = true;
        } else if (key in edits.splatWeights) {
          delete edits.splatWeights[key];
          changed = true;
          splatChanged = true;
        }
      } else if (input.mode === 'erase') {
        const decay = clamp(strength * 0.75 * falloff, 0, 1);
        if (key in edits.heightDeltas) {
          const nextH = Number((edits.heightDeltas[key] * (1 - decay)).toFixed(3));
          if (Math.abs(nextH) < 0.02) {
            delete edits.heightDeltas[key];
          } else {
            edits.heightDeltas[key] = nextH;
          }
          changed = true;
          heightChanged = true;
        }
        if (key in edits.splatWeights) {
          const nextW: Record<string, number> = {};
          for (const [lid, val] of Object.entries(edits.splatWeights[key])) {
            const v = Number((val * (1 - decay)).toFixed(3));
            if (v >= 0.02) nextW[lid] = v;
          }
          if (Object.keys(nextW).length === 0) {
            delete edits.splatWeights[key];
          } else {
            edits.splatWeights[key] = nextW;
          }
          changed = true;
          splatChanged = true;
        }
      }
    }
  }

  return {
    changed,
    heightChanged,
    splatChanged,
    affectedCells,
    dirtyRect: changed
      ? {
          minX: input.worldX - radius - stepX * 2,
          maxX: input.worldX + radius + stepX * 2,
          minZ: input.worldZ - radius - stepZ * 2,
          maxZ: input.worldZ + radius + stepZ * 2,
        }
      : undefined,
  };
}

/**
 * Packs sparse `edits.splatWeights` into two `(gridSize + 1) x (gridSize + 1)` RGBA
 * byte buffers ready for GPU `THREE.DataTexture` linear-filtered splat blending:
 * - `splat0`: `[grass, dirt, stone, sand]`
 * - `splat1`: `[rock, snow, totalAlpha, 255]`
 */
export function packTerrainSplatBuffers(edits: TerrainEditConfig): {
  texSize: number;
  splat0: Uint8Array;
  splat1: Uint8Array;
} {
  const N = edits.gridSize;
  const texSize = N + 1;
  const splat0 = new Uint8Array(texSize * texSize * 4);
  const splat1 = new Uint8Array(texSize * texSize * 4);

  const weights = edits.splatWeights ?? {};
  for (let gz = 0; gz < texSize; gz++) {
    for (let gx = 0; gx < texSize; gx++) {
      const idx = (gz * texSize + gx) * 4;
      const cell = weights[terrainKey(gx, gz)];
      if (!cell) {
        splat1[idx + 3] = 255;
        continue;
      }
      const g = clamp(cell.grass ?? 0, 0, 1);
      const d = clamp(cell.dirt ?? 0, 0, 1);
      const s = clamp(cell.stone ?? 0, 0, 1);
      const sd = clamp(cell.sand ?? 0, 0, 1);
      const rk = clamp(cell.rock ?? 0, 0, 1);
      const sn = clamp(cell.snow ?? 0, 0, 1);
      const total = clamp(g + d + s + sd + rk + sn, 0, 1);

      splat0[idx + 0] = Math.round(g * 255);
      splat0[idx + 1] = Math.round(d * 255);
      splat0[idx + 2] = Math.round(s * 255);
      splat0[idx + 3] = Math.round(sd * 255);

      splat1[idx + 0] = Math.round(rk * 255);
      splat1[idx + 1] = Math.round(sn * 255);
      splat1[idx + 2] = Math.round(total * 255);
      splat1[idx + 3] = 255;
    }
  }

  return { texSize, splat0, splat1 };
}
