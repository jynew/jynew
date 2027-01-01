import { create } from 'zustand';
import { getLocale } from '../core/i18n';
import type { ModCatalogEntry } from '../core/store/modSourceSchema';
import {
  getWorkshopStatusTags,
  JYX3_WORKSHOP_COMPAT_TAG,
  type SteamWorkshopQueryErrorCode,
  type SteamWorkshopQueryOptions,
  type SteamWorkshopSort,
  type SteamWorkshopUserList,
} from '../core/store/steamWorkshop';
import {
  deleteSteamWorkshopItem,
  favoriteWorkshopItem,
  queryWorkshop,
  voteWorkshopItem,
} from '../platform/steamWorkshop';

/**
 * State of the standalone Steam Workshop page (`#/workshop`): recommendation shelves, the paged
 * browse list and the player's own lists. Local subscription / install state is not kept here:
 * the page overlays it from the library in `modStore`, which the download watcher keeps fresh.
 */

export type WorkshopShelfId = 'trend' | 'recent' | 'toprated' | 'friends-favorited';

export const WORKSHOP_HOME_SHELVES: ReadonlyArray<{
  id: WorkshopShelfId;
  label: string;
  sort: SteamWorkshopSort;
  trendDays?: number;
  needsClient?: boolean;
}> = [
  { id: 'trend', label: '本周热门', sort: 'trend', trendDays: 7 },
  { id: 'recent', label: '最新发布', sort: 'recent' },
  { id: 'toprated', label: '好评如潮', sort: 'toprated' },
  { id: 'friends-favorited', label: '好友收藏', sort: 'friends-favorited', needsClient: true },
];

/** Items shown per home shelf (Steam returns up to 50 per page). */
export const WORKSHOP_SHELF_SIZE = 12;

export interface WorkshopListState {
  entries: ModCatalogEntry[];
  loading: boolean;
  errorCode?: SteamWorkshopQueryErrorCode;
  errorDetail?: string;
  page: number;
  totalPages?: number;
  totalResults?: number;
  hasMore: boolean;
  backend?: 'sdk' | 'web' | 'none';
  loadedAt?: number;
}

export interface WorkshopBrowseQuery {
  sort: SteamWorkshopSort;
  trendDays: number;
  search: string;
  /** Extra required tags picked by the player (the compat tag is handled by `compatOnly`). */
  tags: string[];
}

export interface WorkshopStoreState {
  /** Only list items tagged `群侠传2.0`, i.e. built for this engine. */
  compatOnly: boolean;
  shelves: Record<WorkshopShelfId, WorkshopListState>;
  browseQuery: WorkshopBrowseQuery;
  browse: WorkshopListState;
  userList: SteamWorkshopUserList;
  user: WorkshopListState;
  sdkConnected: boolean;
  /** Tags seen on loaded items, most common first, for the tag filter. */
  knownTags: string[];

  loadHome: (force?: boolean) => Promise<void>;
  setBrowseQuery: (patch: Partial<WorkshopBrowseQuery>) => Promise<void>;
  loadBrowsePage: (page: number) => Promise<void>;
  setCompatOnly: (compatOnly: boolean) => Promise<void>;
  loadUserList: (list: SteamWorkshopUserList, page?: number) => Promise<void>;
  refreshUserList: () => Promise<void>;
  deletePublished: (publishedFileId: string, title: string) => Promise<{ ok: boolean; message?: string }>;
  vote: (publishedFileId: string, up: boolean) => Promise<boolean>;
  favorite: (publishedFileId: string, add: boolean) => Promise<boolean>;
}

const emptyList = (): WorkshopListState => ({ entries: [], loading: false, page: 1, hasMore: false });

/** Latest request per list, so a slow response never overwrites a newer one. */
const requestSeq: Record<string, number> = {};

function compatTags(compatOnly: boolean): string[] {
  return compatOnly ? [JYX3_WORKSHOP_COMPAT_TAG] : [];
}

async function runListQuery(
  slot: string,
  options: SteamWorkshopQueryOptions,
  apply: (patch: Partial<WorkshopListState>, sdkConnected?: boolean) => void
): Promise<ModCatalogEntry[] | null> {
  const seq = (requestSeq[slot] = (requestSeq[slot] ?? 0) + 1);
  apply({ loading: true, errorCode: undefined, errorDetail: undefined });
  try {
    const result = await queryWorkshop({ ...options, locale: getLocale() });
    if (requestSeq[slot] !== seq) return null;
    if (!result) {
      apply({ loading: false, entries: [], errorCode: 'needs-steam-client' });
      return null;
    }
    const { response, entries } = result;
    apply(
      {
        loading: false,
        entries,
        page: response.page,
        totalPages: response.totalPages ?? undefined,
        totalResults: response.totalResults ?? undefined,
        hasMore: response.hasMore,
        backend: response.backend,
        errorCode: response.errorCode ?? undefined,
        errorDetail: response.errorDetail ?? undefined,
        loadedAt: Date.now(),
      },
      response.sdkConnected
    );
    return entries;
  } catch (err) {
    if (requestSeq[slot] !== seq) return null;
    apply({ loading: false, errorCode: 'query-failed', errorDetail: (err as Error).message });
    return null;
  }
}

function collectTags(lists: ModCatalogEntry[][], previous: string[]): string[] {
  const statusTags = getWorkshopStatusTags();
  const counts = new Map<string, number>();
  for (const tag of previous) counts.set(tag, 0);
  for (const list of lists) {
    for (const entry of list) {
      for (const tag of entry.tags) {
        if (!entry.steamWorkshop || !tag.trim() || statusTags.has(tag)) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
}

export const useWorkshopStore = create<WorkshopStoreState>((set, get) => ({
  compatOnly: true,
  shelves: {
    trend: emptyList(),
    recent: emptyList(),
    toprated: emptyList(),
    'friends-favorited': emptyList(),
  },
  browseQuery: { sort: 'trend', trendDays: 7, search: '', tags: [] },
  browse: emptyList(),
  userList: 'favorited',
  user: emptyList(),
  sdkConnected: false,
  knownTags: [],

  loadHome: async (force = false) => {
    const { shelves, compatOnly } = get();
    const fresh = (s: WorkshopListState) => s.loadedAt && Date.now() - s.loadedAt < 5 * 60_000;
    const results = await Promise.all(
      WORKSHOP_HOME_SHELVES.map((shelf) => {
        if (!force && fresh(shelves[shelf.id])) return Promise.resolve(shelves[shelf.id].entries);
        return runListQuery(
          `shelf:${shelf.id}`,
          {
            kind: 'browse',
            sort: shelf.sort,
            trendDays: shelf.trendDays,
            page: 1,
            requiredTags: compatTags(compatOnly),
            compatOnly,
            forceRefresh: force,
          },
          (patch, sdkConnected) =>
            set((s) => ({
              shelves: {
                ...s.shelves,
                [shelf.id]: {
                  ...s.shelves[shelf.id],
                  ...patch,
                  entries: patch.entries ? patch.entries.slice(0, WORKSHOP_SHELF_SIZE) : s.shelves[shelf.id].entries,
                },
              },
              ...(sdkConnected === undefined ? {} : { sdkConnected }),
            }))
        );
      })
    );
    set((s) => ({
      knownTags: collectTags(
        results.filter((r): r is ModCatalogEntry[] => Array.isArray(r)),
        s.knownTags
      ),
    }));
  },

  setBrowseQuery: async (patch) => {
    set((s) => ({ browseQuery: { ...s.browseQuery, ...patch } }));
    await get().loadBrowsePage(1);
  },

  loadBrowsePage: async (page) => {
    const { browseQuery, compatOnly } = get();
    const entries = await runListQuery(
      'browse',
      {
        kind: 'browse',
        sort: browseQuery.sort,
        trendDays: browseQuery.trendDays,
        search: browseQuery.search,
        page: Math.max(1, page),
        requiredTags: [...compatTags(compatOnly), ...browseQuery.tags],
        compatOnly,
      },
      (p, sdkConnected) =>
        set((s) => ({
          browse: { ...s.browse, ...p, page: p.page ?? Math.max(1, page) },
          ...(sdkConnected === undefined ? {} : { sdkConnected }),
        }))
    );
    if (entries) set((s) => ({ knownTags: collectTags([entries], s.knownTags) }));
  },

  setCompatOnly: async (compatOnly) => {
    set({ compatOnly });
    // Every list depends on the filter: reload what is visible, invalidate the rest.
    set((s) => ({
      shelves: Object.fromEntries(
        Object.entries(s.shelves).map(([id, list]) => [id, { ...list, loadedAt: undefined }])
      ) as WorkshopStoreState['shelves'],
    }));
    await Promise.all([get().loadHome(true), get().loadBrowsePage(1)]);
  },

  loadUserList: async (list, page = 1) => {
    set({ userList: list });
    // One slot for every user list: they all write `user`, so a slow answer for the
    // list the player just left must not replace the list now shown.
    await runListQuery(
      'user',
      { kind: 'user', userList: list, page: Math.max(1, page) },
      (p, sdkConnected) =>
        set((s) => ({
          user: { ...s.user, ...p, page: p.page ?? Math.max(1, page) },
          ...(sdkConnected === undefined ? {} : { sdkConnected }),
        }))
    );
  },

  refreshUserList: async () => {
    const { userList, user } = get();
    await get().loadUserList(userList, user.page || 1);
  },

  deletePublished: async (publishedFileId, title) => {
    const res = await deleteSteamWorkshopItem(publishedFileId, title);
    if (res.ok) {
      const strip = (entries: ModCatalogEntry[]) =>
        entries.filter((e) => e.steamWorkshop?.publishedFileId !== publishedFileId);
      set((s) => {
        const nextUserEntries = strip(s.user.entries);
        const removedFromUser = nextUserEntries.length < s.user.entries.length;
        const nextBrowseEntries = strip(s.browse.entries);
        const removedFromBrowse = nextBrowseEntries.length < s.browse.entries.length;
        return {
          user: {
            ...s.user,
            entries: nextUserEntries,
            totalResults:
              removedFromUser && typeof s.user.totalResults === 'number'
                ? Math.max(0, s.user.totalResults - 1)
                : s.user.totalResults,
          },
          browse: {
            ...s.browse,
            entries: nextBrowseEntries,
            totalResults:
              removedFromBrowse && typeof s.browse.totalResults === 'number'
                ? Math.max(0, s.browse.totalResults - 1)
                : s.browse.totalResults,
          },
          shelves: Object.fromEntries(
            Object.entries(s.shelves).map(([id, list]) => [
              id,
              { ...list, entries: strip(list.entries) },
            ])
          ) as WorkshopStoreState['shelves'],
        };
      });
    }
    return { ok: res.ok, message: res.message };
  },

  vote: async (publishedFileId, up) => {
    const res = await voteWorkshopItem(publishedFileId, up);
    return res.ok;
  },

  favorite: async (publishedFileId, add) => {
    const res = await favoriteWorkshopItem(publishedFileId, add);
    if (res.ok && get().userList === 'favorited' && !add) {
      set((s) => ({
        user: {
          ...s.user,
          entries: s.user.entries.filter((e) => e.steamWorkshop?.publishedFileId !== publishedFileId),
        },
      }));
    }
    return res.ok;
  },
}));
