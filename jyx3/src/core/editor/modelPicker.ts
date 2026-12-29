import type { ModAssetCategory } from '../schema/modSchema';

export type ModelPickerSourceFilter = 'all' | 'imported' | 'builtin' | 'favorites' | 'recent';
export type ModelPickerCategory = 'character' | 'scene' | 'prop' | 'chest' | 'vfx';
export type ModelPickerCategoryFilter = 'all' | ModelPickerCategory;

export interface ModelPickerItem {
  /** Stable unique identifier across imported + built-in entries. */
  key: string;
  /** Bound model path / URL stored into the MOD entity field. */
  url: string;
  /** Optional scene meta JSON URL for built-in scene models. */
  metaUrl?: string;
  /** Human-readable model name. */
  name: string;
  source: 'imported' | 'builtin';
  category: ModelPickerCategory;
  /** Lowercase format extension such as 'glb', 'gltf', 'fbx', 'obj'. */
  format: string;
  /** Collection label (defaults to DEFAULT_LOCAL_COLLECTION or DEFAULT_BUILTIN_COLLECTION). */
  collection: string;
  /** Normalized slash-delimited directory path used to build the folder tree. */
  folderPath: string;
  /** Optional file size in bytes (imported assets). */
  sizeBytes?: number;
  /** Optional secondary badge / note (e.g. 'battle', 'sample', 'jyx2'). */
  subtitle?: string;
  /** ModAssetEntry.id when source === 'imported' (used for batch collection updates). */
  assetId?: string;
  /** Key in mod.builtinAssetCollections when source === 'builtin'. */
  builtinCollectionKey?: string;
}

export interface ModelFolderTreeNode {
  path: string;
  name: string;
  count: number;
  children: ModelFolderTreeNode[];
}

export interface ModelPickerFilterOptions {
  query?: string;
  source?: ModelPickerSourceFilter;
  category?: ModelPickerCategoryFilter;
  collection?: string;
  format?: string;
  folderPath?: string;
  favorites?: ReadonlySet<string>;
  recentUrls?: readonly string[];
}

export interface ModelPickerPrefs {
  recentUrls: string[];
  favoriteUrls: string[];
}

const PREFS_STORAGE_KEY = 'jyx3_model_picker_prefs_v1';
const MAX_RECENT_MODELS = 24;

export function normalizeModelCategory(
  category: ModAssetCategory | string | undefined
): ModelPickerCategory {
  if (category === 'character') return 'character';
  if (category === 'scene') return 'scene';
  if (category === 'chest') return 'chest';
  if (category === 'vfx') return 'vfx';
  return 'prop';
}

export function inferModelPickerFormat(url: string, explicitFormat?: string): string {
  const clean = explicitFormat?.trim().toLowerCase();
  if (clean) return clean;
  const bare = url.split('#')[0].split('?')[0];
  const dot = bare.lastIndexOf('.');
  if (dot >= 0 && dot < bare.length - 1) {
    return bare.slice(dot + 1).toLowerCase();
  }
  return 'glb';
}

export function extractModelFolderPath(url: string, fallbackFolder = 'models'): string {
  const bare = url.split('#')[0].split('?')[0].replace(/\\/g, '/').replace(/^\/+/, '');
  const idx = bare.lastIndexOf('/');
  if (idx <= 0) return fallbackFolder;
  return bare.slice(0, idx);
}

export function buildModelFolderTree(items: readonly ModelPickerItem[]): ModelFolderTreeNode[] {
  interface MutableNode {
    path: string;
    name: string;
    count: number;
    children: Map<string, MutableNode>;
  }

  const roots = new Map<string, MutableNode>();

  for (const item of items) {
    const normalized = item.folderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!normalized) continue;
    const segments = normalized.split('/').filter(Boolean);
    let level = roots;
    let accum = '';
    for (const seg of segments) {
      accum = accum ? `${accum}/${seg}` : seg;
      let node = level.get(seg);
      if (!node) {
        node = { path: accum, name: seg, count: 0, children: new Map() };
        level.set(seg, node);
      }
      node.count += 1;
      level = node.children;
    }
  }

  const toArray = (map: Map<string, MutableNode>): ModelFolderTreeNode[] =>
    Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
      .map((n) => ({
        path: n.path,
        name: n.name,
        count: n.count,
        children: toArray(n.children),
      }));

  return toArray(roots);
}

export function filterModelPickerItems(
  items: readonly ModelPickerItem[],
  opts: ModelPickerFilterOptions
): ModelPickerItem[] {
  const source = opts.source ?? 'all';
  const category = opts.category ?? 'all';
  const collection = opts.collection?.trim() || 'ALL';
  const format = opts.format?.trim().toLowerCase() || 'all';
  const folderPath = opts.folderPath?.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || '';
  const tokens = (opts.query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const favSet = opts.favorites;
  const recentIndex = new Map<string, number>();
  if (opts.recentUrls) {
    opts.recentUrls.forEach((u, idx) => {
      if (!recentIndex.has(u)) recentIndex.set(u, idx);
    });
  }

  const filtered = items.filter((item) => {
    if (source === 'imported' && item.source !== 'imported') return false;
    if (source === 'builtin' && item.source !== 'builtin') return false;
    if (source === 'favorites' && (!favSet || !favSet.has(item.url))) return false;
    if (source === 'recent' && !recentIndex.has(item.url)) return false;

    if (category !== 'all' && item.category !== category) return false;
    if (collection !== 'ALL' && item.collection !== collection) return false;
    if (format !== 'all' && item.format.toLowerCase() !== format) return false;

    if (folderPath) {
      const normalizedItemFolder = item.folderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      if (
        normalizedItemFolder !== folderPath &&
        !normalizedItemFolder.startsWith(`${folderPath}/`)
      ) {
        return false;
      }
    }

    if (tokens.length > 0) {
      const haystack = `${item.name} ${item.url} ${item.format} ${item.collection} ${item.category} ${item.subtitle ?? ''}`.toLowerCase();
      for (const tok of tokens) {
        if (!haystack.includes(tok)) return false;
      }
    }

    return true;
  });

  if (source === 'recent') {
    return [...filtered].sort(
      (a, b) => (recentIndex.get(a.url) ?? 9999) - (recentIndex.get(b.url) ?? 9999)
    );
  }

  return filtered;
}

export function pushRecentModelUrl(
  list: readonly string[],
  url: string,
  limit = MAX_RECENT_MODELS
): string[] {
  const clean = url.trim();
  if (!clean) return [...list];
  const next = [clean, ...list.filter((u) => u !== clean)];
  return next.slice(0, Math.max(1, limit));
}

export function toggleFavoriteModelUrl(list: readonly string[], url: string): string[] {
  const clean = url.trim();
  if (!clean) return [...list];
  if (list.includes(clean)) {
    return list.filter((u) => u !== clean);
  }
  return [clean, ...list];
}

export function loadModelPickerPrefs(): ModelPickerPrefs {
  try {
    if (typeof localStorage === 'undefined') return { recentUrls: [], favoriteUrls: [] };
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { recentUrls: [], favoriteUrls: [] };
    const parsed = JSON.parse(raw) as Partial<ModelPickerPrefs>;
    return {
      recentUrls: Array.isArray(parsed.recentUrls)
        ? parsed.recentUrls.filter((x): x is string => typeof x === 'string' && x.length > 0)
        : [],
      favoriteUrls: Array.isArray(parsed.favoriteUrls)
        ? parsed.favoriteUrls.filter((x): x is string => typeof x === 'string' && x.length > 0)
        : [],
    };
  } catch {
    return { recentUrls: [], favoriteUrls: [] };
  }
}

export function saveModelPickerPrefs(prefs: ModelPickerPrefs): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}
