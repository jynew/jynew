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

export interface FoliageBrushStrokeInput {
  mode: Exclude<FoliageBrushMode, 'off'>;
  worldX: number;
  worldZ: number;
  radius: number;
  /** 1..10 density scale */
  density: number;
  /** Random uniform scale minimum (0.3..3.0) */
  scaleMin: number;
  /** Random uniform scale maximum (0.3..3.0) */
  scaleMax: number;
  /** Active species list to scatter (or restrict erase when `eraseOnlySelected` is true) */
  speciesIds: string[];
  /** Optional custom GLB URL keyed by speciesId */
  customGltfUrls?: Record<string, string>;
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
  const density = clamp(input.density, 1, 10);
  const sMin = clamp(Math.min(input.scaleMin, input.scaleMax), 0.3, 3.0);
  const sMax = clamp(Math.max(input.scaleMin, input.scaleMax), sMin, 3.0);
  const maxTotal = Math.max(100, input.maxTotalInstances ?? MAX_SCENE_FOLIAGE_INSTANCES);
  let total = countFoliageInstances(config);
  if (total >= maxTotal) {
    return { changed: false, added: 0, removed: 0, totalInstances: total };
  }

  // Build spatial hash of existing instances near the brush disk for O(1) Poisson spacing checks
  const avgBaseSpacing =
    speciesList.reduce((sum, id) => {
      const preset = FOLIAGE_SPECIES_MAP.get(id);
      if (preset) return sum + preset.baseSpacing;
      // Custom 3D foliage models (trees/shrubs/rocks) default to slightly wider spacing
      return sum + (input.customGltfUrls?.[id] ? 1.15 : 0.72);
    }, 0) / speciesList.length;
  const densityFactor = 1.65 - ((density - 1) / 9) * 1.1; // 1.65 at d=1 .. 0.55 at d=10
  const minSpacing = Math.max(0.24, avgBaseSpacing * densityFactor);
  const minSpacingSq = minSpacing * minSpacing;
  const cellSize = minSpacing;
  const occGrid = new Map<string, Array<[number, number]>>();
  const hashKey = (x: number, z: number) =>
    `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
  const pad = radius + minSpacing * 1.5;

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
      const k = hashKey(ix, iz);
      let arr = occGrid.get(k);
      if (!arr) {
        arr = [];
        occGrid.set(k, arr);
      }
      arr.push([ix, iz]);
    }
  }

  const isFree = (x: number, z: number): boolean => {
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = occGrid.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const ddx = list[i][0] - x;
          const ddz = list[i][1] - z;
          if (ddx * ddx + ddz * ddz < minSpacingSq) return false;
        }
      }
    }
    return true;
  };

  const layerMap = new Map<string, FoliageLayer>();
  for (const layer of config.layers) {
    layerMap.set(layer.speciesId, layer);
  }

  const rand = makeRng(input.seed);
  // Attempt count proportional to brush disk area & density, capped per stamp for crisp 60fps
  const area = Math.PI * radius * radius;
  const attempts = Math.min(
    180,
    Math.max(4, Math.round((area / (minSpacing * minSpacing)) * 0.45))
  );

  let added = 0;
  for (let i = 0; i < attempts && total < maxTotal; i++) {
    const r = radius * Math.sqrt(rand());
    const ang = rand() * Math.PI * 2;
    const x = input.worldX + Math.cos(ang) * r;
    const z = input.worldZ + Math.sin(ang) * r;
    if (!isFree(x, z)) continue;

    const y = input.sampleY(x, z);
    if (y === null || !Number.isFinite(y)) continue;

    const speciesId = speciesList[Math.floor(rand() * speciesList.length)];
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
    const scale = rnd2(sMin + rand() * (sMax - sMin));
    layer.instances.push([rnd2(x), rnd2(y), rnd2(z), rotY, scale]);
    const k = hashKey(x, z);
    let arr = occGrid.get(k);
    if (!arr) {
      arr = [];
      occGrid.set(k, arr);
    }
    arr.push([x, z]);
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
