/**
 * Pure TypeScript procedural foliage scatter & erase brush engine (#1545).
 * Zero Three.js / DOM dependencies — safe for `src/core/` and Vitest unit tests.
 */

import type {
  FoliageInstanceTuple,
  FoliageLayer,
  SceneFoliageConfig,
} from '../schema/modSchema';

export type FoliageBrushMode = 'off' | 'scatter' | 'erase';

export type FoliageSpeciesId =
  | 'grass_short'
  | 'grass_tall'
  | 'flower_yellow'
  | 'flower_pink'
  | 'flower_white'
  | 'bush_low'
  | 'fern';

export interface FoliageSpeciesPreset {
  id: FoliageSpeciesId;
  label: string;
  swatch: string;
  accentSwatch?: string;
  /** Default rendered width in meters at scale=1. */
  baseWidth: number;
  /** Default rendered height in meters at scale=1. */
  baseHeight: number;
  /** Minimum world-space spacing (meters) between instances at density=5. */
  baseSpacing: number;
  /** Wind sway amplitude passed into stylized lambert foliage shader. */
  windAmp: number;
  /** Visual card profile used by FoliageScatterSystem. */
  style: 'grass' | 'tall_grass' | 'flower' | 'bush' | 'fern';
}

export const FOLIAGE_SPECIES: FoliageSpeciesPreset[] = [
  {
    id: 'grass_short',
    label: '青草丛',
    swatch: '#55873e',
    baseWidth: 0.72,
    baseHeight: 0.42,
    baseSpacing: 0.55,
    windAmp: 0.14,
    style: 'grass',
  },
  {
    id: 'grass_tall',
    label: '高草芦苇',
    swatch: '#467634',
    baseWidth: 0.86,
    baseHeight: 0.92,
    baseSpacing: 0.72,
    windAmp: 0.22,
    style: 'tall_grass',
  },
  {
    id: 'flower_yellow',
    label: '野黄花',
    swatch: '#5d8d40',
    accentSwatch: '#f3cb46',
    baseWidth: 0.68,
    baseHeight: 0.48,
    baseSpacing: 0.65,
    windAmp: 0.16,
    style: 'flower',
  },
  {
    id: 'flower_pink',
    label: '桃粉野花',
    swatch: '#57853e',
    accentSwatch: '#f48fb1',
    baseWidth: 0.68,
    baseHeight: 0.5,
    baseSpacing: 0.68,
    windAmp: 0.16,
    style: 'flower',
  },
  {
    id: 'flower_white',
    label: '白山菊',
    swatch: '#55853d',
    accentSwatch: '#f5f5ef',
    baseWidth: 0.66,
    baseHeight: 0.46,
    baseSpacing: 0.66,
    windAmp: 0.15,
    style: 'flower',
  },
  {
    id: 'bush_low',
    label: '低矮灌木',
    swatch: '#3a6c33',
    baseWidth: 1.25,
    baseHeight: 0.88,
    baseSpacing: 1.15,
    windAmp: 0.08,
    style: 'bush',
  },
  {
    id: 'fern',
    label: '山蕨',
    swatch: '#417d40',
    baseWidth: 0.95,
    baseHeight: 0.55,
    baseSpacing: 0.8,
    windAmp: 0.13,
    style: 'fern',
  },
];

export const FOLIAGE_SPECIES_MAP = new Map<string, FoliageSpeciesPreset>(
  FOLIAGE_SPECIES.map((s) => [s.id, s])
);

export const MAX_SCENE_FOLIAGE_INSTANCES = 15000;

/** Generates a deterministic speciesId for a custom 3D model URL (`#1549`). */
export function makeCustomFoliageSpeciesId(gltfUrl: string): string {
  const clean = gltfUrl.trim().replace(/\\/g, '/');
  const filePart = (clean.split(/[?#]/)[0].split('/').pop() || 'model')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]+/g, '_')
    .slice(0, 24);
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `custom_${filePart || 'mesh'}_${hash.toString(36).slice(0, 6)}`;
}

/** Extracts a human-readable display name for a built-in or custom foliage species. */
export function getFoliageSpeciesDisplayName(speciesId: string, gltfUrl?: string): string {
  const builtin = FOLIAGE_SPECIES_MAP.get(speciesId);
  if (builtin) return builtin.label;
  if (gltfUrl) {
    const clean = gltfUrl.split(/[?#]/)[0].replace(/\\/g, '/');
    const base = clean.split('/').pop() || speciesId;
    return base.replace(/\.[^.]+$/, '') || speciesId;
  }
  return speciesId;
}

export interface FoliageSpeciesRule {
  /** Relative spawn ratio weight (default 1). */
  weight?: number;
  /** Base minimum center-to-center spacing in meters at scale 1× & density 5 (overrides preset). */
  spacing?: number;
  /** Optional per-species min scale override (0.3..3.0). */
  scaleMin?: number;
  /** Optional per-species max scale override (0.3..3.0). */
  scaleMax?: number;
}

export function getDefaultSpeciesSpacing(
  speciesId: string,
  customGltfUrls?: Record<string, string>
): number {
  const preset = FOLIAGE_SPECIES_MAP.get(speciesId);
  if (preset) return preset.baseSpacing;
  return customGltfUrls?.[speciesId] ? 1.6 : 0.72;
}

/**
 * Non-linear density-to-spacing multiplier (#1571):
 * - At density >= 5: preserves classic linear range (5 → 1.16, 6 → 1.038, 10 → 0.55).
 * - At density < 5: expands exponentially so low values scatter sparse forests (1 → ~4.87, 0.5 → ~5.82).
 */
export function computeFoliageDensityFactor(density: number): number {
  const d = clamp(density, 0.2, 10);
  if (d >= 5) return 1.16 - ((d - 5) / 5) * 0.61;
  return 1.16 * Math.pow(4.2, (5 - d) / 4);
}

export interface FoliageBrushStrokeInput {
  mode: Exclude<FoliageBrushMode, 'off'>;
  worldX: number;
  worldZ: number;
  radius: number;
  /** 0.5..10 density scale (lower values exponentially widen spacing) */
  density: number;
  /** Random uniform scale minimum (0.3..3.0) */
  scaleMin: number;
  /** Random uniform scale maximum (0.3..3.0) */
  scaleMax: number;
  /** Active species list to scatter (or restrict erase when `eraseOnlySelected` is true) */
  speciesIds: string[];
  /** Optional custom GLB URL keyed by speciesId */
  customGltfUrls?: Record<string, string>;
  /** Optional per-species spacing / weight / scale overrides (#1571) */
  speciesRules?: Record<string, FoliageSpeciesRule>;
  /** When mixing multiple species, enforce wider same-species clearance and ratio balancing (default true). */
  antiClump?: boolean;
  /** When erasing, if true only erase species listed in `speciesIds` */
  eraseOnlySelected?: boolean;
  /** Samples terrain / floor elevation at `(x, z)` (returns `null` to skip out-of-bounds spots). */
  sampleY: (x: number, z: number) => number | null;
  /** Optional deterministic RNG seed for tests */
  seed?: number;
  /** Cap total scene instances across all layers (defaults to 15000). */
  maxTotalInstances?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function rnd2(v: number): number {
  return Math.round(v * 100) / 100;
}

function rnd3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function makeRng(seed?: number): () => number {
  if (seed === undefined) return Math.random;
  let s = (Math.trunc(seed) >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function cloneFoliageConfig(
  config?: SceneFoliageConfig | null
): SceneFoliageConfig {
  if (!config?.layers?.length) return { layers: [] };
  return {
    layers: config.layers.map((layer) => ({
      speciesId: layer.speciesId,
      ...(layer.gltfUrl ? { gltfUrl: layer.gltfUrl } : {}),
      ...(layer.colorTint ? { colorTint: layer.colorTint } : {}),
      instances: layer.instances.map(
        (t) => [t[0], t[1], t[2], t[3], t[4]] as FoliageInstanceTuple
      ),
    })),
  };
}

export function countFoliageInstances(config?: SceneFoliageConfig | null): number {
  if (!config?.layers?.length) return 0;
  let total = 0;
  for (const layer of config.layers) {
    total += layer.instances.length;
  }
  return total;
}

export function hasAnyFoliage(config?: SceneFoliageConfig | null): boolean {
  return countFoliageInstances(config) > 0;
}

/**
 * Applies a single interactive foliage scatter or erase stamp into `config` (mutates in place).
 */
export function applyFoliageBrushStroke(
  config: SceneFoliageConfig,
  input: FoliageBrushStrokeInput
): { changed: boolean; added: number; removed: number; totalInstances: number } {
  const radius = clamp(input.radius, 0.5, 24);
  const rSq = radius * radius;

  if (input.mode === 'erase') {
    const filterSet =
      input.eraseOnlySelected && input.speciesIds.length > 0
        ? new Set(input.speciesIds)
        : null;
    let removed = 0;
    const keptLayers: FoliageLayer[] = [];
    for (const layer of config.layers) {
      if (filterSet && !filterSet.has(layer.speciesId)) {
        keptLayers.push(layer);
        continue;
      }
      const nextInst: FoliageInstanceTuple[] = [];
      for (const inst of layer.instances) {
        const dx = inst[0] - input.worldX;
        const dz = inst[2] - input.worldZ;
        if (dx * dx + dz * dz <= rSq) {
          removed++;
        } else {
          nextInst.push(inst);
        }
      }
      if (nextInst.length > 0) {
        layer.instances = nextInst;
        keptLayers.push(layer);
      }
    }
    config.layers = keptLayers;
    return {
      changed: removed > 0,
      added: 0,
      removed,
      totalInstances: countFoliageInstances(config),
    };
  }

  // Scatter mode
  const speciesList =
    input.speciesIds.length > 0 ? input.speciesIds : ['grass_short'];
  const density = clamp(input.density, 0.2, 10);
  const sMin = clamp(Math.min(input.scaleMin, input.scaleMax), 0.3, 3.0);
  const sMax = clamp(Math.max(input.scaleMin, input.scaleMax), sMin, 3.0);
  const maxTotal = Math.max(100, input.maxTotalInstances ?? MAX_SCENE_FOLIAGE_INSTANCES);
  const antiClump = input.antiClump !== false && speciesList.length > 1;
  const SAME_SPECIES_REPULSION = 1.55;
  let total = countFoliageInstances(config);
  if (total >= maxTotal) {
    return { changed: false, added: 0, removed: 0, totalInstances: total };
  }

  const densityFactor = computeFoliageDensityFactor(density);
  const speciesUrlLookup: Record<string, string> = { ...(input.customGltfUrls ?? {}) };
  for (const layer of config.layers) {
    if (layer.gltfUrl && !speciesUrlLookup[layer.speciesId]) {
      speciesUrlLookup[layer.speciesId] = layer.gltfUrl;
    }
  }
  const getBaseSpacing = (id: string): number => {
    const custom = input.speciesRules?.[id]?.spacing;
    if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0.1) {
      return clamp(custom, 0.2, 30);
    }
    return getDefaultSpeciesSpacing(id, speciesUrlLookup);
  };
  const getEffectiveRadius = (id: string, scale: number): number =>
    Math.max(0.12, getBaseSpacing(id) * densityFactor * 0.5 * Math.max(0.45, scale));

  // Build spatial hash of existing instances near the brush disk storing [x, z, speciesId, effectiveRadius]
  let maxRadiusSeen = 0.24;
  for (const id of speciesList) {
    const rule = input.speciesRules?.[id];
    const spMax = clamp(rule?.scaleMax ?? sMax, 0.3, 3.0);
    maxRadiusSeen = Math.max(maxRadiusSeen, getEffectiveRadius(id, spMax));
  }
  const cellSize = Math.max(0.4, maxRadiusSeen * 1.5);
  const pad = radius + maxRadiusSeen * (antiClump ? SAME_SPECIES_REPULSION * 2.2 : 2.2) + 1.0;

  type OccEntry = [number, number, string, number];
  const occGrid = new Map<string, OccEntry[]>();
  const hashKey = (x: number, z: number) =>
    `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
  const speciesCounts = new Map<string, number>();
  let totalCounted = 0;

  for (const layer of config.layers) {
    for (const inst of layer.instances) {
      const ix = inst[0];
      const iz = inst[2];
      if (
        Math.abs(ix - input.worldX) > pad ||
        Math.abs(iz - input.worldZ) > pad
      ) {
        continue;
      }
      const effR = getEffectiveRadius(layer.speciesId, inst[4] ?? 1);
      if (effR > maxRadiusSeen) maxRadiusSeen = effR;
      const k = hashKey(ix, iz);
      let arr = occGrid.get(k);
      if (!arr) {
        arr = [];
        occGrid.set(k, arr);
      }
      arr.push([ix, iz, layer.speciesId, effR]);
      if (speciesList.includes(layer.speciesId)) {
        speciesCounts.set(layer.speciesId, (speciesCounts.get(layer.speciesId) ?? 0) + 1);
        totalCounted++;
      }
    }
  }

  const searchCells = Math.min(
    4,
    Math.max(1, Math.ceil((maxRadiusSeen * 2 * (antiClump ? SAME_SPECIES_REPULSION : 1)) / cellSize))
  );

  const isFree = (x: number, z: number, speciesId: string, candR: number): boolean => {
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    for (let dz = -searchCells; dz <= searchCells; dz++) {
      for (let dx = -searchCells; dx <= searchCells; dx++) {
        const list = occGrid.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const entry = list[i];
          const ddx = entry[0] - x;
          const ddz = entry[1] - z;
          let minDist = candR + entry[3];
          if (antiClump && entry[2] === speciesId) {
            minDist *= SAME_SPECIES_REPULSION;
          }
          if (ddx * ddx + ddz * ddz < minDist * minDist) return false;
        }
      }
    }
    return true;
  };

  // Precompute normalized target share per species from weights
  const weights = speciesList.map((id) => {
    const w = input.speciesRules?.[id]?.weight;
    return typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const targetShares = weights.map((w) => w / totalWeight);

  const rand = makeRng(input.seed);
  let lastPickedSpecies: string | null = null;
  const pickSpecies = (): string => {
    if (speciesList.length === 1) return speciesList[0];
    if (!antiClump) {
      let r = rand() * totalWeight;
      for (let i = 0; i < speciesList.length; i++) {
        r -= weights[i];
        if (r <= 0) return speciesList[i];
      }
      return speciesList[speciesList.length - 1];
    }
    // Weighted deficit selection with small jitter & repeat penalty to prevent clumping streaks
    let bestIdx = 0;
    let bestScore = -Infinity;
    const denom = Math.max(1, totalCounted);
    for (let i = 0; i < speciesList.length; i++) {
      const id = speciesList[i];
      const curShare = (speciesCounts.get(id) ?? 0) / denom;
      let score = targetShares[i] - curShare + (rand() - 0.5) * 0.22;
      if (id === lastPickedSpecies) score -= 0.18;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return speciesList[bestIdx];
  };

  const layerMap = new Map<string, FoliageLayer>();
  for (const layer of config.layers) {
    layerMap.set(layer.speciesId, layer);
  }

  // Average minimum spacing across selected species weighted by target ratio for attempt budgeting
  const weightedSpacing = speciesList.reduce(
    (sum, id, idx) => sum + getBaseSpacing(id) * densityFactor * targetShares[idx],
    0
  );
  const avgScale = (sMin + sMax) * 0.5;
  const refSpacing = Math.max(0.24, weightedSpacing * Math.max(0.6, avgScale));
  const area = Math.PI * radius * radius;
  const attempts = Math.min(
    180,
    Math.max(1, Math.round((area / (refSpacing * refSpacing)) * 0.45))
  );

  let added = 0;
  for (let i = 0; i < attempts && total < maxTotal; i++) {
    const r = radius * Math.sqrt(rand());
    const ang = rand() * Math.PI * 2;
    const x = input.worldX + Math.cos(ang) * r;
    const z = input.worldZ + Math.sin(ang) * r;

    const speciesId = pickSpecies();
    const rule = input.speciesRules?.[speciesId];
    const spMin = clamp(Math.min(rule?.scaleMin ?? sMin, rule?.scaleMax ?? sMax), 0.3, 3.0);
    const spMax = clamp(Math.max(rule?.scaleMin ?? sMin, rule?.scaleMax ?? sMax), spMin, 3.0);
    const scale = rnd2(spMin + rand() * (spMax - spMin));
    const candR = getEffectiveRadius(speciesId, scale);
    if (!isFree(x, z, speciesId, candR)) continue;

    const y = input.sampleY(x, z);
    if (y === null || !Number.isFinite(y)) continue;

    let layer = layerMap.get(speciesId);
    const customUrl = input.customGltfUrls?.[speciesId];
    if (!layer) {
      layer = {
        speciesId,
        ...(customUrl ? { gltfUrl: customUrl } : {}),
        instances: [],
      };
      config.layers.push(layer);
      layerMap.set(speciesId, layer);
    } else if (customUrl && !layer.gltfUrl) {
      layer.gltfUrl = customUrl;
    }

    const rotY = rnd3(rand() * Math.PI * 2);
    layer.instances.push([rnd2(x), rnd2(y), rnd2(z), rotY, scale]);
    const k = hashKey(x, z);
    let arr = occGrid.get(k);
    if (!arr) {
      arr = [];
      occGrid.set(k, arr);
    }
    arr.push([x, z, speciesId, candR]);
    speciesCounts.set(speciesId, (speciesCounts.get(speciesId) ?? 0) + 1);
    totalCounted++;
    lastPickedSpecies = speciesId;
    added++;
    total++;
  }

  return {
    changed: added > 0,
    added,
    removed: 0,
    totalInstances: total,
  };
}
