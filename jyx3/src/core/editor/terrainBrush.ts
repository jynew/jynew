/**
 * Pure TypeScript 3D terrain sculpting & multi-layer splat-blending brush engine.
 * Zero Three.js / DOM dependencies — safe for `src/core/` and Vitest unit tests.
 */

import type {
  TerrainBounds,
  TerrainCustomLayer,
  TerrainEditConfig,
  TerrainPaintLayerId,
} from '../schema/modSchema';

export const MAX_CUSTOM_TERRAIN_LAYERS = 8;
export const MAX_TOTAL_TERRAIN_LAYERS = 14;

export interface ResolvedTerrainLayer {
  id: string;
  label: string;
  swatch: string;
  desc: string;
  builtin: boolean;
  textureUrl?: string;
  slot: number;
}

export type TerrainBrushMode =
  | 'off'
  | 'raise'
  | 'lower'
  | 'flatten'
  | 'smooth'
  | 'paint'
  | 'blend'
  | 'erase';

export type TerrainBrushShape =
  | 'dome'
  | 'ridge'
  | 'hill'
  | 'plateau'
  | 'cliff'
  | 'ravine'
  | 'noise'
  | 'custom';

export type TerrainFalloffCurve = 'smooth' | 'linear' | 'sharp' | 'flat';

/** Grayscale heightmap mask sampled bilinearly over the brush footprint (`0..1`). */
export interface TerrainHeightmapMask {
  id: string;
  name: string;
  size: number;
  /** Row-major `size * size` normalized heights in `[0, 1]`. */
  values: number[];
  /** Optional small preview thumbnail data URL for the Studio UI. */
  previewDataUrl?: string;
}

export interface TerrainBrushProfileOptions {
  shape?: TerrainBrushShape;
  falloffCurve?: TerrainFalloffCurve;
  /** Brush rotation around vertical Y axis in degrees (`0..360`). */
  angleDeg?: number;
  /** Elongation ratio along local X axis (`0.25..3.0`, 1 = circular). */
  aspect?: number;
  /** Procedural ridged/FBM noise modulation amplitude (`0..1`). */
  noiseIntensity?: number;
  /** Procedural noise frequency multiplier (`0.5..8`). */
  noiseScale?: number;
  /** Flat top fraction for `plateau` shape (`0.15..0.85`). */
  plateauTopRatio?: number;
  /** Single-click stamp mode (applies full profile once per click instead of dragging). */
  stampMode?: boolean;
  /** Custom imported grayscale heightmap when `shape === 'custom'`. */
  customMask?: TerrainHeightmapMask | null;
}

export interface TerrainBrushPreset {
  id: string;
  name: string;
  desc: string;
  mode?: Exclude<TerrainBrushMode, 'off'>;
  radius?: number;
  strength?: number;
  shape: TerrainBrushShape;
  falloffCurve: TerrainFalloffCurve;
  angleDeg: number;
  aspect: number;
  noiseIntensity: number;
  noiseScale: number;
  plateauTopRatio: number;
  stampMode: boolean;
  customMask?: TerrainHeightmapMask | null;
  builtin?: boolean;
}

export const TERRAIN_BRUSH_SHAPES: Array<{
  id: TerrainBrushShape;
  label: string;
  desc: string;
}> = [
  { id: 'dome', label: '圆顶平滑', desc: '经典余弦圆丘衰减' },
  { id: 'ridge', label: '锐利山脊', desc: '沿方向拉长的峻峭山脊' },
  { id: 'hill', label: '自然缓丘', desc: '柔和起伏的天然小山坡' },
  { id: 'plateau', label: '平顶台地', desc: '顶部平坦、四周陡落的高台' },
  { id: 'cliff', label: '陡峭断崖', desc: '一侧高台、一侧峭壁的阶崖' },
  { id: 'ravine', label: '峡谷裂壑', desc: '适合压低刻画山涧与峡谷' },
  { id: 'noise', label: '嶙峋奇峰', desc: '多频山脊噪声形成的天然岩峰' },
  { id: 'custom', label: '自定义图', desc: '导入 PNG/JPG 灰度高度图笔刷' },
];

export const TERRAIN_FALLOFF_CURVES: Array<{
  id: TerrainFalloffCurve;
  label: string;
}> = [
  { id: 'smooth', label: '平滑' },
  { id: 'linear', label: '线性' },
  { id: 'sharp', label: '锐利' },
  { id: 'flat', label: '硬边' },
];

export const TERRAIN_BRUSH_PRESETS: TerrainBrushPreset[] = [
  {
    id: 'soft_hill',
    name: '连绵缓丘',
    desc: '自然柔和的江南远山丘陵',
    mode: 'raise',
    radius: 8,
    strength: 0.55,
    shape: 'hill',
    falloffCurve: 'smooth',
    angleDeg: 0,
    aspect: 1.25,
    noiseIntensity: 0.18,
    noiseScale: 2.0,
    plateauTopRatio: 0.55,
    stampMode: false,
    builtin: true,
  },
  {
    id: 'sharp_ridge',
    name: '险峻山脊',
    desc: '可旋转方向的狭长武侠剑脊',
    mode: 'raise',
    radius: 7.5,
    strength: 0.7,
    shape: 'ridge',
    falloffCurve: 'sharp',
    angleDeg: 25,
    aspect: 2.1,
    noiseIntensity: 0.25,
    noiseScale: 2.8,
    plateauTopRatio: 0.5,
    stampMode: false,
    builtin: true,
  },
  {
    id: 'table_mountain',
    name: '平顶高台',
    desc: '山寨/祭坛/论剑台专用平顶山台',
    mode: 'raise',
    radius: 8,
    strength: 0.75,
    shape: 'plateau',
    falloffCurve: 'sharp',
    angleDeg: 0,
    aspect: 1.0,
    noiseIntensity: 0.08,
    noiseScale: 2.4,
    plateauTopRatio: 0.62,
    stampMode: true,
    builtin: true,
  },
  {
    id: 'sheer_cliff',
    name: '绝壁断崖',
    desc: '一侧平坡一侧陡壁的悬崖地貌',
    mode: 'raise',
    radius: 7,
    strength: 0.75,
    shape: 'cliff',
    falloffCurve: 'sharp',
    angleDeg: 0,
    aspect: 1.6,
    noiseIntensity: 0.16,
    noiseScale: 3.0,
    plateauTopRatio: 0.55,
    stampMode: false,
    builtin: true,
  },
  {
    id: 'canyon_cut',
    name: '裂谷深涧',
    desc: '快速切出溪谷或一线天峡道',
    mode: 'lower',
    radius: 6,
    strength: 0.7,
    shape: 'ravine',
    falloffCurve: 'sharp',
    angleDeg: 0,
    aspect: 2.0,
    noiseIntensity: 0.22,
    noiseScale: 2.6,
    plateauTopRatio: 0.5,
    stampMode: false,
    builtin: true,
  },
  {
    id: 'craggy_peak',
    name: '峥嵘奇峰',
    desc: '单点盖章生成自然嶙峋主峰',
    mode: 'raise',
    radius: 9,
    strength: 0.85,
    shape: 'noise',
    falloffCurve: 'smooth',
    angleDeg: 0,
    aspect: 1.15,
    noiseIntensity: 0.65,
    noiseScale: 3.2,
    plateauTopRatio: 0.55,
    stampMode: true,
    builtin: true,
  },
];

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

export function getEffectiveTerrainLayers(
  edits?: TerrainEditConfig | null
): ResolvedTerrainLayer[] {
  const out: ResolvedTerrainLayer[] = TERRAIN_LAYERS.map((l, idx) => ({
    id: l.id,
    label: l.label,
    swatch: l.swatch,
    desc: l.desc,
    builtin: true,
    textureUrl: edits?.layerTextures?.[l.id] || undefined,
    slot: idx,
  }));
  const seen = new Set<string>(TERRAIN_LAYER_IDS);
  const custom: TerrainCustomLayer[] = edits?.customLayers ?? [];
  for (const cl of custom) {
    if (!cl || !cl.id || seen.has(cl.id)) continue;
    if (out.length >= MAX_TOTAL_TERRAIN_LAYERS) break;
    seen.add(cl.id);
    out.push({
      id: cl.id,
      label: cl.label || cl.id,
      swatch: cl.swatch || '#7a9a58',
      desc: cl.desc || '自定义地表贴图',
      builtin: false,
      textureUrl: cl.textureUrl || undefined,
      slot: out.length,
    });
  }
  return out;
}

export interface TerrainBrushStrokeInput extends TerrainBrushProfileOptions {
  mode: Exclude<TerrainBrushMode, 'off'>;
  worldX: number;
  worldZ: number;
  radius: number;
  /** Brush intensity 0.05..1.0 */
  strength: number;
  /** Active surface layer when mode === 'paint' (built-in or custom layer ID) */
  layer?: string;
  /** Target height delta when mode === 'flatten' */
  flattenTargetDelta?: number;
}

export function cloneTerrainEdits(
  src: TerrainEditConfig,
  fallbackBounds?: TerrainBounds,
  fallbackGridSize = 64
): TerrainEditConfig {
  const cloned: TerrainEditConfig = {
    gridSize: src.gridSize ?? fallbackGridSize,
    bounds: src.bounds
      ? { ...src.bounds }
      : fallbackBounds
        ? { ...fallbackBounds }
        : undefined,
    heightDeltas: { ...(src.heightDeltas ?? {}) },
    splatWeights: Object.fromEntries(
      Object.entries(src.splatWeights ?? {}).map(([k, v]) => [k, { ...v }])
    ),
    tileRepeat: src.tileRepeat ?? 10,
  };
  if (src.layerTextures) {
    cloned.layerTextures = { ...src.layerTextures };
  }
  if (src.customLayers?.length) {
    cloned.customLayers = src.customLayers.map((cl) => ({ ...cl }));
  }
  return cloned;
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

export function hasAnyTerrainPaintWeights(edits?: TerrainEditConfig | null): boolean {
  if (!edits) return false;
  return hasOwnEntries(edits.splatWeights);
}

export function hasAnyTerrainEdits(edits?: TerrainEditConfig | null): boolean {
  if (!edits) return false;
  return (
    hasOwnEntries(edits.heightDeltas) ||
    hasOwnEntries(edits.splatWeights) ||
    hasOwnEntries(edits.layerTextures) ||
    Boolean(edits.customLayers && edits.customLayers.length > 0)
  );
}

function terrainKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function hash2D(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const n00 = hash2D(ix, iz);
  const n10 = hash2D(ix + 1, iz);
  const n01 = hash2D(ix, iz + 1);
  const n11 = hash2D(ix + 1, iz + 1);
  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uz;
}

function ridgedFbm2D(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = valueNoise2D(x * freq + 17.3 * o, z * freq + 31.7 * o);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return norm > 0 ? sum / norm : 0;
}

function applyFalloffCurve(t: number, curve: TerrainFalloffCurve): number {
  const c = clamp(t, 0, 1);
  if (curve === 'linear') return c;
  if (curve === 'sharp') return c * c;
  if (curve === 'flat') return c <= 0 ? 0 : c >= 0.25 ? 1 : c / 0.25;
  // 'smooth': cosine dome
  return 0.5 * (1 - Math.cos(Math.PI * c));
}

function sampleCustomHeightmapMask(
  mask: TerrainHeightmapMask,
  u: number,
  v: number
): number {
  const size = Math.max(2, Math.floor(mask.size));
  if (!mask.values || mask.values.length < size * size) return 0;
  const su = (u * 0.5 + 0.5) * (size - 1);
  const sv = (v * 0.5 + 0.5) * (size - 1);
  if (su < 0 || su > size - 1 || sv < 0 || sv > size - 1) return 0;
  const x0 = clamp(Math.floor(su), 0, size - 1);
  const z0 = clamp(Math.floor(sv), 0, size - 1);
  const x1 = clamp(x0 + 1, 0, size - 1);
  const z1 = clamp(z0 + 1, 0, size - 1);
  const tx = su - x0;
  const tz = sv - z0;
  const v00 = mask.values[z0 * size + x0] ?? 0;
  const v10 = mask.values[z0 * size + x1] ?? 0;
  const v01 = mask.values[z1 * size + x0] ?? 0;
  const v11 = mask.values[z1 * size + x1] ?? 0;
  const a = v00 * (1 - tx) + v10 * tx;
  const b = v01 * (1 - tx) + v11 * tx;
  return clamp(a * (1 - tz) + b * tz, 0, 1);
}

/**
 * Evaluates a normalized terrain brush weight in `[0, 1]` at local coordinates `(normX, normZ)`
 * where `normX = (worldX - centerX) / radius`, `normZ = (worldZ - centerZ) / radius`.
 * Supports mountain ridges, plateaus, cliffs, ravines, ridged noise peaks, rotation, elongation,
 * and imported grayscale heightmap masks (#1551).
 */
export function evaluateTerrainBrushProfile(
  normX: number,
  normZ: number,
  opts?: TerrainBrushProfileOptions
): number {
  const shape: TerrainBrushShape = opts?.shape ?? 'dome';
  const curve: TerrainFalloffCurve = opts?.falloffCurve ?? 'smooth';
  const angleRad = -((opts?.angleDeg ?? 0) * Math.PI) / 180;
  const aspect = clamp(opts?.aspect ?? 1, 0.25, 3.0);
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const rx = normX * cosA - normZ * sinA;
  const rz = normX * sinA + normZ * cosA;
  const u = rx / aspect;
  const v = rz;
  const r = Math.hypot(u, v);

  if (shape === 'custom' && opts?.customMask && opts.customMask.values.length >= 4) {
    if (Math.abs(u) > 1 || Math.abs(v) > 1) return 0;
    const sampled = sampleCustomHeightmapMask(opts.customMask, u, v);
    const edgeFade = r >= 1 ? 0 : r <= 0.85 ? 1 : (1 - r) / 0.15;
    let val = sampled * applyFalloffCurve(edgeFade, curve);
    const nInt = clamp(opts.noiseIntensity ?? 0, 0, 1);
    if (nInt > 1e-3 && val > 1e-4) {
      const nScale = clamp(opts.noiseScale ?? 2.2, 0.5, 8);
      const n = ridgedFbm2D(u * nScale + 4.1, v * nScale + 7.3, 3);
      val = clamp(val * (1 - nInt * 0.45 + n * nInt * 0.75), 0, 1);
    }
    return val;
  }

  if (r >= 1) return 0;
  const radialFade = applyFalloffCurve(1 - r, curve);

  let base = 0;
  if (shape === 'dome') {
    base = radialFade;
  } else if (shape === 'hill') {
    const gauss = Math.exp(-2.35 * r * r);
    const rim = r <= 0.75 ? 1 : (1 - r) / 0.25;
    base = gauss * applyFalloffCurve(rim, curve);
  } else if (shape === 'plateau') {
    const topR = clamp(opts?.plateauTopRatio ?? 0.55, 0.15, 0.85);
    if (r <= topR) {
      base = 1;
    } else {
      base = applyFalloffCurve(1 - (r - topR) / (1 - topR), curve);
    }
  } else if (shape === 'ridge') {
    // Winding mountain spine along local X with steep ridged flanks
    const spineOffset = Math.sin(u * Math.PI * 0.85) * 0.14;
    const crossDist = clamp(Math.abs(v - spineOffset) / 0.85, 0, 1);
    const alongFade = applyFalloffCurve(1 - Math.abs(u), 'smooth');
    const crossRidge = Math.pow(1 - crossDist, curve === 'sharp' ? 1.85 : 1.35);
    base = crossRidge * alongFade * (0.35 + 0.65 * radialFade);
  } else if (shape === 'cliff') {
    // Terraced high shelf on v < 0 dropping steeply across v ≈ 0 to low ground on v > 0
    const cliffSlope = clamp(0.5 - v * 2.8, 0, 1);
    const terrace = cliffSlope * cliffSlope * (3 - 2 * cliffSlope);
    base = terrace * radialFade;
  } else if (shape === 'ravine') {
    // Deep V-shaped trench running along local X with soft tapering ends
    const trenchOffset = Math.sin(u * Math.PI * 0.7) * 0.12;
    const crossDist = clamp(Math.abs(v - trenchOffset) / 0.72, 0, 1);
    const vCut = Math.pow(1 - crossDist, 1.55);
    const along = applyFalloffCurve(1 - Math.abs(u), 'smooth');
    base = vCut * along * radialFade;
  } else if (shape === 'noise') {
    const nScale = clamp(opts?.noiseScale ?? 2.8, 0.5, 8);
    const fbm = ridgedFbm2D(u * nScale + 3.7, v * nScale + 9.2, 3);
    base = (0.3 + 0.7 * fbm) * radialFade;
  } else {
    base = radialFade;
  }

  const nInt = clamp(opts?.noiseIntensity ?? 0, 0, 1);
  if (nInt > 1e-3 && shape !== 'noise' && base > 1e-4) {
    const nScale = clamp(opts?.noiseScale ?? 2.2, 0.5, 8);
    const n = ridgedFbm2D(u * nScale + 5.1, v * nScale + 2.9, 3);
    // Modulate while keeping edge envelope strictly zero at r >= 1
    base = clamp(base * (1 - nInt * 0.42 + n * nInt * 0.78), 0, 1);
  }

  return clamp(base, 0, 1);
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
  const aspect = clamp(input.aspect ?? 1, 0.25, 3.0);
  const maxExtent = radius * Math.max(1, aspect);
  const strength = clamp(input.strength, 0.05, 1.0);
  const stepX = spanX / N;
  const stepZ = spanZ / N;

  const minGx = clamp(Math.floor((input.worldX - maxExtent - b.minX) / stepX), 0, N);
  const maxGx = clamp(Math.ceil((input.worldX + maxExtent - b.minX) / stepX), 0, N);
  const minGz = clamp(Math.floor((input.worldZ - maxExtent - b.minZ) / stepZ), 0, N);
  const maxGz = clamp(Math.ceil((input.worldZ + maxExtent - b.minZ) / stepZ), 0, N);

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
  const activeLayer: string = input.layer ?? 'grass';
  const activeLayerIds = getEffectiveTerrainLayers(edits).map((l) => l.id);
  if (!activeLayerIds.includes(activeLayer)) activeLayerIds.push(activeLayer);
  const stampBoost = input.stampMode ? 3.2 : 1.0;

  let changed = false;
  let heightChanged = false;
  let splatChanged = false;
  let affectedCells = 0;

  for (let gz = minGz; gz <= maxGz; gz++) {
    const cz = b.minZ + gz * stepZ;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cx = b.minX + gx * stepX;
      const normX = (cx - input.worldX) / radius;
      const normZ = (cz - input.worldZ) / radius;
      const falloff = evaluateTerrainBrushProfile(normX, normZ, input);
      if (falloff <= 1e-4) continue;

      const key = terrainKey(gx, gz);
      affectedCells++;

      if (input.mode === 'raise' || input.mode === 'lower') {
        const sign = input.mode === 'raise' ? 1 : -1;
        const deltaStep = sign * strength * 0.42 * stampBoost * falloff;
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
        const cellLayerIds = new Set<string>(activeLayerIds);
        for (const existingLid of Object.keys(cur)) cellLayerIds.add(existingLid);
        // Blend other layers softly downward while boosting activeLayer
        for (const lid of cellLayerIds) {
          if (lid === activeLayer) continue;
          const v = cur[lid] ?? 0;
          if (v > 0) {
            cur[lid] = v * (1 - addAmount * 0.65);
          }
        }
        cur[activeLayer] = Math.min(1, (cur[activeLayer] ?? 0) + addAmount);

        // Normalize only if total exceeds 1.0 (keeping total <= 1.0 allows smooth blend over original ground!)
        let sum = 0;
        for (const lid of cellLayerIds) sum += cur[lid] ?? 0;
        if (sum > 1) {
          for (const lid of cellLayerIds) {
            if (cur[lid]) cur[lid] = cur[lid] / sum;
          }
        }

        const cleaned: Record<string, number> = {};
        for (const lid of cellLayerIds) {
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
        for (const lid of activeLayerIds) {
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
          minX: input.worldX - maxExtent - stepX * 2,
          maxX: input.worldX + maxExtent + stepX * 2,
          minZ: input.worldZ - maxExtent - stepZ * 2,
          maxZ: input.worldZ + maxExtent + stepZ * 2,
        }
      : undefined,
  };
}

/**
 * Packs sparse `edits.splatWeights` into four `(gridSize + 1) x (gridSize + 1)` RGBA
 * byte buffers (supporting 6 built-in + up to 8 custom layers = 14 total layers):
 * - `splat0`: slots 0..3 `[grass, dirt, stone, sand]`
 * - `splat1`: slots 4..7 `[rock, snow, custom0, custom1]`
 * - `splat2`: slots 8..11 `[custom2, custom3, custom4, custom5]`
 * - `splat3`: `[custom6, custom7, totalAlpha, 255]`
 */
export function packTerrainSplatBuffers(edits: TerrainEditConfig): {
  texSize: number;
  splat0: Uint8Array;
  splat1: Uint8Array;
  splat2: Uint8Array;
  splat3: Uint8Array;
  layerCount: number;
} {
  const N = edits.gridSize;
  const texSize = N + 1;
  const byteLen = texSize * texSize * 4;
  const splat0 = new Uint8Array(byteLen);
  const splat1 = new Uint8Array(byteLen);
  const splat2 = new Uint8Array(byteLen);
  const splat3 = new Uint8Array(byteLen);

  const layers = getEffectiveTerrainLayers(edits);
  const slices = [splat0, splat1, splat2, splat3];
  const weights = edits.splatWeights ?? {};
  for (let gz = 0; gz < texSize; gz++) {
    for (let gx = 0; gx < texSize; gx++) {
      const idx = (gz * texSize + gx) * 4;
      const cell = weights[terrainKey(gx, gz)];
      if (!cell) {
        splat3[idx + 3] = 255;
        continue;
      }
      let sum = 0;
      for (let i = 0; i < layers.length; i++) {
        const w = clamp(cell[layers[i].id] ?? 0, 0, 1);
        if (w <= 0) continue;
        sum += w;
        const slice = slices[i >> 2];
        slice[idx + (i & 3)] = Math.round(w * 255);
      }
      splat3[idx + 2] = Math.round(clamp(sum, 0, 1) * 255);
      splat3[idx + 3] = 255;
    }
  }

  return { texSize, splat0, splat1, splat2, splat3, layerCount: layers.length };
}
