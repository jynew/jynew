import type {
  ModCategory,
  ModSourceKind,
  ResolvedStoreModItem,
} from './modSourceSchema';

export type ModStoreSortBy = 'featured' | 'recent' | 'name' | 'scenes' | 'updated';

export interface ModStoreFilterState {
  query: string;
  sourceIds: string[];
  category: 'all' | ModCategory;
  tags: string[];
  favoritesOnly: boolean;
  withSavesOnly: boolean;
  sortBy: ModStoreSortBy;
}

export const DEFAULT_MOD_STORE_FILTER: ModStoreFilterState = {
  query: '',
  sourceIds: [],
  category: 'all',
  tags: [],
  favoritesOnly: false,
  withSavesOnly: false,
  sortBy: 'featured',
};

export interface StoreFacets {
  totalCount: number;
  favoritesCount: number;
  withSavesCount: number;
  categories: Array<{ category: ModCategory; count: number }>;
  sources: Array<{
    sourceId: string;
    sourceName: string;
    sourceKind: ModSourceKind;
    count: number;
  }>;
  tags: Array<{ tag: string; count: number }>;
}

export function filterAndSortStoreMods(
  items: ResolvedStoreModItem[],
  filter: ModStoreFilterState
): ResolvedStoreModItem[] {
  const q = filter.query.trim().toLowerCase();
  const sourceSet = new Set(filter.sourceIds);
  const tagSet = new Set(filter.tags);

  const filtered = items.filter((item) => {
    if (sourceSet.size > 0 && !sourceSet.has(item.sourceId)) return false;
    if (filter.category !== 'all' && item.entry.category !== filter.category) return false;
    if (filter.favoritesOnly && !item.isFavorite) return false;
    if (filter.withSavesOnly && item.saveCount <= 0) return false;
    if (tagSet.size > 0) {
      const entryTags = new Set(item.entry.tags);
      for (const reqTag of tagSet) {
        if (!entryTags.has(reqTag)) return false;
      }
    }
    if (q) {
      const haystack = [
        item.entry.name,
        item.entry.subtitle,
        item.entry.description,
        item.entry.author,
        item.entry.id,
        item.sourceName,
        ...item.entry.tags,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (filter.sortBy === 'recent') {
      const ta = a.lastPlayedAt ?? '';
      const tb = b.lastPlayedAt ?? '';
      if (ta !== tb) return tb.localeCompare(ta);
    } else if (filter.sortBy === 'scenes') {
      const sa = a.entry.stats?.scenes ?? 0;
      const sb = b.entry.stats?.scenes ?? 0;
      if (sa !== sb) return sb - sa;
    } else if (filter.sortBy === 'name') {
      const cmp = a.entry.name.localeCompare(b.entry.name, 'zh-CN');
      if (cmp !== 0) return cmp;
    } else if (filter.sortBy === 'updated') {
      const ua = a.entry.updatedAt ?? '';
      const ub = b.entry.updatedAt ?? '';
      if (ua !== ub) return ub.localeCompare(ua);
    } else {
      // 'featured': favorites/recent/featured -> builtin/local/installed-workshop priority -> scene count
      const fa = a.entry.featured ? 1 : 0;
      const fb = b.entry.featured ? 1 : 0;
      if (fa !== fb) return fb - fa;
      const rankKind = (item: ResolvedStoreModItem): number => {
        if (item.sourceKind === 'builtin') return 4;
        if (item.sourceKind === 'local' || item.sourceKind === 'local-dir') return 3;
        if (item.sourceKind === 'steam-workshop') {
          if (item.entry.steamWorkshop?.installed) return 2;
          if (item.entry.steamWorkshop?.subscribed) return 1;
          return 0;
        }
        return 0;
      };
      const ka = rankKind(a);
      const kb = rankKind(b);
      if (ka !== kb) return kb - ka;
      if (a.sourceKind === 'steam-workshop' && b.sourceKind === 'steam-workshop') {
        const subA = a.entry.steamWorkshop?.subscriptions ?? 0;
        const subB = b.entry.steamWorkshop?.subscriptions ?? 0;
        if (subA !== subB) return subB - subA;
      }
      if (a.saveCount !== b.saveCount) return b.saveCount - a.saveCount;
    }
    return a.entry.name.localeCompare(b.entry.name, 'zh-CN');
  });

  return sorted;
}

export function collectStoreFacets(items: ResolvedStoreModItem[]): StoreFacets {
  const catMap = new Map<ModCategory, number>();
  const srcMap = new Map<
    string,
    { sourceId: string; sourceName: string; sourceKind: ModSourceKind; count: number }
  >();
  const tagMap = new Map<string, number>();

  let favoritesCount = 0;
  let withSavesCount = 0;

  for (const item of items) {
    if (item.isFavorite) favoritesCount++;
    if (item.saveCount > 0) withSavesCount++;

    catMap.set(item.entry.category, (catMap.get(item.entry.category) ?? 0) + 1);

    const existingSrc = srcMap.get(item.sourceId);
    if (existingSrc) {
      existingSrc.count += 1;
    } else {
      srcMap.set(item.sourceId, {
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        sourceKind: item.sourceKind,
        count: 1,
      });
    }

    for (const tag of item.entry.tags) {
      tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
    }
  }

  return {
    totalCount: items.length,
    favoritesCount,
    withSavesCount,
    categories: Array.from(catMap.entries()).map(([category, count]) => ({
      category,
      count,
    })),
    sources: Array.from(srcMap.values()),
    tags: Array.from(tagMap.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN')),
  };
}
