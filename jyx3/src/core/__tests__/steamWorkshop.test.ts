import { describe, expect, it } from 'vitest';
import {
  buildCatalogEntryFromWorkshopItem,
  formatSteamCount,
  getSteamProtocolStoreUrl,
  getSteamProtocolWorkshopItemUrl,
  getSteamProtocolWorkshopUrl,
  getSteamWorkshopItemUrl,
  getWorkshopDownloadPercent,
  getWorkshopItemStatusBadge,
  getWorkshopRatingPercent,
  getWorkshopStatusTags,
  getWorkshopVisibilityBadge,
  inferWorkshopRemoteCompat,
  isLikelyLegacyWorkshopItem,
  isPlayableWorkshopEntry,
  isWorkshopEntryInLibrary,
  JYX3_STEAM_APP_ID,
  JYX3_WORKSHOP_COMPAT_TAG,
  JYX3_STEAM_STORE_URL,
  JYX3_STEAM_WORKSHOP_URL,
  STEAM_WORKSHOP_SOURCE_ID,
  stripSteamBbCode,
  type SteamWorkshopItemPayload,
} from '../store/steamWorkshop';
import {
  canEditStoreMod,
  getModSourceOriginBadge,
  isModSourceEditable,
  type ModSourceState,
  type ResolvedStoreModItem,
} from '../store/modSourceSchema';
import {
  collectStoreFacets,
  DEFAULT_MOD_STORE_FILTER,
  filterAndSortStoreMods,
} from '../store/modStoreFilter';
import { isSteamWorkshopRuntimeAvailable } from '../../platform/steamWorkshop';
import { collectEnabledStoreMods } from '../../store/modStore';

function makePayload(overrides: Partial<SteamWorkshopItemPayload> = {}): SteamWorkshopItemPayload {
  return {
    publishedFileId: '2962729276',
    appId: JYX3_STEAM_APP_ID,
    title: '群侠传·诗酒芳华录',
    description: '[h1]武侠大作[/h1]\n[b]多线剧情[/b]\n[*]20+可攻略队友',
    author: '工坊大侠',
    previewUrl: 'https://images.steamusercontent.com/ugc/demo/preview.jpg',
    tags: ['武侠', '剧情'],
    fileSizeBytes: 52 * 1024 * 1024,
    timeCreated: 1700000000,
    timeUpdated: 1710000000,
    subscriptions: 31745,
    favorited: 2100,
    views: 56885,
    subscribed: false,
    installed: false,
    downloading: false,
    downloadPending: false,
    needsUpdate: false,
    compatibility: 'not-installed',
    sourceOrigin: 'browse',
    ...overrides,
  };
}

describe('Steam Workshop core domain, Web isolation & homepage integration', () => {
  it('exposes canonical Steam AppID 2098790 store and workshop URLs', () => {
    expect(JYX3_STEAM_APP_ID).toBe(2098790);
    expect(JYX3_STEAM_STORE_URL).toBe('https://store.steampowered.com/app/2098790/');
    expect(JYX3_STEAM_WORKSHOP_URL).toBe('https://steamcommunity.com/app/2098790/workshop/');
    expect(getSteamWorkshopItemUrl('2962729276')).toBe(
      'https://steamcommunity.com/sharedfiles/filedetails/?id=2962729276'
    );
    expect(getSteamProtocolWorkshopItemUrl('2962729276')).toBe(
      'steam://url/CommunityFilePage/2962729276'
    );
    expect(getSteamProtocolWorkshopUrl()).toBe('steam://url/SteamWorkshopPage/2098790');
    expect(getSteamProtocolStoreUrl()).toBe('steam://store/2098790');
  });

  it('disables Steam Workshop source & publishing outside PC Tauri runtime (Web mode)', () => {
    expect(isSteamWorkshopRuntimeAvailable()).toBe(false);
  });

  it('strips Steam BBCode and formats Chinese subscription counts cleanly', () => {
    expect(
      stripSteamBbCode('[h1]标题[/h1]\n[b]加粗[/b] [url=https://example.com]链接[/url]\n[*]要点1')
    ).toBe('标题\n加粗 链接\n· 要点1');
    expect(formatSteamCount(0)).toBe('0');
    expect(formatSteamCount(850)).toBe('850');
    expect(formatSteamCount(31745)).toBe('3.2万');
    expect(formatSteamCount(125000)).toBe('13万');
  });

  it('converts installed JYX3, legacy JYX2, downloading, and browsed Workshop payloads into ModCatalogEntry', () => {
    // 1. Installed JYX3 directory project -> directly playable, read-only (clone-before-edit)
    const playableEntry = buildCatalogEntryFromWorkshopItem(
      makePayload({
        publishedFileId: '3788256066',
        subscribed: true,
        installed: true,
        compatibility: 'jyx3-directory',
        projectPath: 'D:\\SteamLibrary\\steamapps\\workshop\\content\\2098790\\3788256066',
        projectFormat: 'directory',
        jyx3ModId: 'workshop-wuxia-hero',
        jyx3ModName: '工坊自制武侠传',
        jyx3ModVersion: '1.2.0',
        sourceOrigin: 'subscribed',
      })
    );
    expect(playableEntry.id).toBe('workshop-wuxia-hero');
    expect(playableEntry.name).toBe('工坊自制武侠传');
    expect(playableEntry.writable).toBe(false);
    expect(isPlayableWorkshopEntry(playableEntry)).toBe(true);
    expect(getWorkshopItemStatusBadge(playableEntry.steamWorkshop!)).toEqual({
      label: '已安装 · 可游玩',
      tone: 'ready',
    });

    // 2. Installed legacy JYX2 Unity AssetBundle -> visible with legacy badge, not directly playable
    const legacyEntry = buildCatalogEntryFromWorkshopItem(
      makePayload({
        subscribed: true,
        installed: true,
        compatibility: 'legacy-jyx2',
        installDir: 'D:\\SteamLibrary\\steamapps\\workshop\\content\\2098790\\2962729276',
        sourceOrigin: 'disk',
      })
    );
    expect(isPlayableWorkshopEntry(legacyEntry)).toBe(false);
    expect(getWorkshopItemStatusBadge(legacyEntry.steamWorkshop!)).toEqual({
      label: '已安装 · 初代旧版',
      tone: 'legacy',
    });
    expect(legacyEntry.tags).toContain('初代旧版');
    expect(legacyEntry.description).not.toContain('[h1]');

    // 3. Actively downloading Workshop item
    const downloadingEntry = buildCatalogEntryFromWorkshopItem(
      makePayload({
        subscribed: true,
        installed: false,
        downloading: true,
        downloadBytes: 42_000_000,
        downloadTotalBytes: 100_000_000,
      })
    );
    expect(getWorkshopDownloadPercent(downloadingEntry.steamWorkshop)).toBe(42);
    expect(getWorkshopItemStatusBadge(downloadingEntry.steamWorkshop!)).toEqual({
      label: '下载中 42%',
      tone: 'downloading',
    });
    expect(isPlayableWorkshopEntry(downloadingEntry)).toBe(false);

    // 4. Browsed unsubscribed items: the 群侠传2.0 tag separates JYX3 uploads from legacy ones
    const browseEntry = buildCatalogEntryFromWorkshopItem(makePayload());
    expect(isPlayableWorkshopEntry(browseEntry)).toBe(false);
    expect(getWorkshopItemStatusBadge(browseEntry.steamWorkshop!)).toEqual({
      label: '疑似初代旧版',
      tone: 'legacy',
    });
    const taggedEntry = buildCatalogEntryFromWorkshopItem(
      makePayload({ tags: [JYX3_WORKSHOP_COMPAT_TAG, '武侠'] })
    );
    expect(getWorkshopItemStatusBadge(taggedEntry.steamWorkshop!)).toEqual({
      label: '2.0兼容',
      tone: 'browse',
    });
    expect(taggedEntry.tags).toContain('2.0兼容');
    expect(taggedEntry.tags).not.toContain(JYX3_WORKSHOP_COMPAT_TAG);
  });

  it('flags likely legacy JYX2 uploads before download and reads Steam vote data', () => {
    expect(JYX3_WORKSHOP_COMPAT_TAG).toBe('V2.0');
    expect(inferWorkshopRemoteCompat(['V2.0', 'wuxia'])).toBe('jyx3-tagged');
    expect(inferWorkshopRemoteCompat(['v2.0'])).toBe('jyx3-tagged');
    expect(inferWorkshopRemoteCompat(['jyx3', 'wuxia'])).toBe('jyx3-tagged');
    expect(inferWorkshopRemoteCompat([' 群侠传2.0 ', '武侠'])).toBe('jyx3-tagged');
    expect(inferWorkshopRemoteCompat(['jyx2', 'wuxia'], true)).toBe('jyx3-tagged');
    expect(inferWorkshopRemoteCompat(['武侠'])).toBe('untagged');

    const withLocalCover = buildCatalogEntryFromWorkshopItem(
      makePayload({
        previewUrl: undefined,
        jyx3ModCoverPath: 'assets/jyx2/ui/jyx2-banner.png',
        jyx3ModLogoPath: 'assets/jyx2/ui/jyx2-logo.png',
        jyx3Metadata: true,
      })
    );
    expect(withLocalCover.coverUrl).toBe('assets/jyx2/ui/jyx2-banner.png');
    expect(withLocalCover.logoUrl).toBe('assets/jyx2/ui/jyx2-logo.png');
    expect(withLocalCover.steamWorkshop?.remoteCompat).toBe('jyx3-tagged');

    const untagged = buildCatalogEntryFromWorkshopItem(makePayload()).steamWorkshop!;
    expect(isLikelyLegacyWorkshopItem(untagged)).toBe(true);
    // Once installed, the folder inspection is authoritative.
    const installedJyx3 = buildCatalogEntryFromWorkshopItem(
      makePayload({ subscribed: true, installed: true, compatibility: 'jyx3-directory', projectPath: 'D:\\ws\\1' })
    ).steamWorkshop!;
    expect(isLikelyLegacyWorkshopItem(installedJyx3)).toBe(false);

    const voted = buildCatalogEntryFromWorkshopItem(
      makePayload({ votesUp: 90, votesDown: 10, voteScore: 0.88 })
    ).steamWorkshop!;
    expect(getWorkshopRatingPercent(voted)).toBe(90);
    expect(getWorkshopRatingPercent(buildCatalogEntryFromWorkshopItem(makePayload()).steamWorkshop)).toBeNull();
    expect(getWorkshopStatusTags().has('2.0兼容')).toBe(true);

    expect(getWorkshopVisibilityBadge('public')).toEqual({ label: '公开', tone: 'public' });
    expect(getWorkshopVisibilityBadge('private')).toEqual({ label: '私密', tone: 'private' });
    expect(getWorkshopVisibilityBadge('unlisted')).toEqual({ label: '仅限链接', tone: 'unlisted' });
    expect(getWorkshopVisibilityBadge('friends')).toEqual({ label: '仅好友', tone: 'friends' });
    expect(getWorkshopVisibilityBadge(undefined)).toBeNull();
    const withVis = buildCatalogEntryFromWorkshopItem(
      makePayload({ visibility: 'private', ownerSteamId: '76561198000000001' })
    ).steamWorkshop!;
    expect(withVis.visibility).toBe('private');
    expect(withVis.ownerSteamId).toBe('76561198000000001');
  });

  it('puts only subscribed, fully downloaded JYX3 Workshop MODs on the "全部" shelf', () => {
    const ready = buildCatalogEntryFromWorkshopItem(
      makePayload({
        publishedFileId: '1',
        subscribed: true,
        installed: true,
        compatibility: 'jyx3-directory',
        projectPath: 'D:\\ws\\1',
        jyx3ModId: 'ws-ready',
      })
    );
    const downloading = buildCatalogEntryFromWorkshopItem(
      makePayload({ publishedFileId: '2', subscribed: true, installed: true, downloading: true, compatibility: 'jyx3-directory', projectPath: 'D:\\ws\\2' })
    );
    const legacy = buildCatalogEntryFromWorkshopItem(
      makePayload({ publishedFileId: '3', subscribed: true, installed: true, compatibility: 'legacy-jyx2' })
    );
    const browsed = buildCatalogEntryFromWorkshopItem(makePayload({ publishedFileId: '4', tags: [JYX3_WORKSHOP_COMPAT_TAG] }));
    const leftover = buildCatalogEntryFromWorkshopItem(
      makePayload({ publishedFileId: '5', subscribed: false, installed: true, compatibility: 'jyx3-directory', projectPath: 'D:\\ws\\5' })
    );

    expect(isWorkshopEntryInLibrary(ready)).toBe(true);
    expect(ready.featured).toBe(true);
    for (const entry of [downloading, legacy, browsed, leftover]) {
      expect(isWorkshopEntryInLibrary(entry)).toBe(false);
    }

    const source: ModSourceState = {
      config: {
        id: STEAM_WORKSHOP_SOURCE_ID,
        name: 'Steam 创意工坊',
        kind: 'steam-workshop',
        enabled: true,
        readOnly: true,
        addedAt: '2026-12-17T00:00:00.000Z',
      },
      status: 'ready',
      mods: [ready, downloading, legacy, browsed, leftover],
    };
    const shelf = collectEnabledStoreMods([source], { favorites: [], recentPlayed: {} }, {});
    expect(shelf.map((it) => it.entry.id)).toEqual(['ws-ready']);
  });

  it('enforces read-only clone-before-edit policy and integrates steam-workshop source in store filters/sorting', () => {
    expect(isModSourceEditable('steam-workshop')).toBe(false);
    expect(isModSourceEditable('steam-workshop', true)).toBe(false);

    const builtinItem: ResolvedStoreModItem = {
      key: 'jyx3-builtin::sample',
      sourceId: 'jyx3-builtin',
      sourceName: '官方内置数据源',
      sourceKind: 'builtin',
      isFavorite: false,
      saveCount: 0,
      entry: {
        id: 'jyx2-sample-ducheng',
        name: '渡城残魂传',
        subtitle: '官方样例',
        description: '',
        version: '1.0.0',
        author: 'jynew',
        category: 'wuxia',
        tags: ['官方'],
        featured: true,
      },
    };
    const wsInstalledItem: ResolvedStoreModItem = {
      key: `${STEAM_WORKSHOP_SOURCE_ID}::ws-installed`,
      sourceId: STEAM_WORKSHOP_SOURCE_ID,
      sourceName: 'Steam 创意工坊',
      sourceKind: 'steam-workshop',
      isFavorite: false,
      saveCount: 0,
      entry: buildCatalogEntryFromWorkshopItem(
        makePayload({
          publishedFileId: '3000000001',
          title: '工坊可游玩作品',
          subscribed: true,
          installed: true,
          compatibility: 'jyx3-directory',
          projectPath: 'D:\\Workshop\\3000000001',
          projectFormat: 'directory',
          subscriptions: 120,
        })
      ),
    };
    const wsBrowseItem: ResolvedStoreModItem = {
      key: `${STEAM_WORKSHOP_SOURCE_ID}::ws-browse`,
      sourceId: STEAM_WORKSHOP_SOURCE_ID,
      sourceName: 'Steam 创意工坊',
      sourceKind: 'steam-workshop',
      isFavorite: false,
      saveCount: 0,
      entry: buildCatalogEntryFromWorkshopItem(
        makePayload({
          publishedFileId: '2865781508',
          title: '金庸群侠传3D重制版',
          subscriptions: 43998,
        })
      ),
    };

    expect(canEditStoreMod(wsInstalledItem)).toBe(false);

    const combined = [wsBrowseItem, wsInstalledItem, builtinItem];
    const sorted = filterAndSortStoreMods(combined, DEFAULT_MOD_STORE_FILTER);
    expect(sorted.map((i) => i.entry.name)).toEqual([
      '渡城残魂传',
      '工坊可游玩作品',
      '金庸群侠传3D重制版',
    ]);

    const facets = collectStoreFacets(combined);
    expect(facets.sources.some((s) => s.sourceKind === 'steam-workshop' && s.count === 2)).toBe(true);
  });

  it('classifies every MOD source kind clearly into builtin, local MOD, and remote origin badges', () => {
    expect(getModSourceOriginBadge('builtin')).toMatchObject({
      origin: 'local',
      tone: 'builtin',
      originLabel: '内置',
      detailLabel: '官方',
    });
    expect(getModSourceOriginBadge('local')).toMatchObject({
      origin: 'local',
      tone: 'local',
      originLabel: '本地',
      detailLabel: '工程',
    });
    expect(getModSourceOriginBadge('local-dir')).toMatchObject({
      origin: 'local',
      tone: 'local',
      originLabel: '本地',
      detailLabel: '目录',
    });
    expect(getModSourceOriginBadge('inline-json')).toMatchObject({
      origin: 'local',
      tone: 'local',
      originLabel: '本地',
      detailLabel: 'JSON',
    });
    expect(getModSourceOriginBadge('remote')).toMatchObject({
      origin: 'remote',
      tone: 'remote',
      originLabel: '远端',
      detailLabel: '网络',
    });
    expect(getModSourceOriginBadge('steam-workshop')).toMatchObject({
      origin: 'remote',
      tone: 'remote',
      originLabel: '远端',
      detailLabel: '创意工坊',
      label: '远端 · 创意工坊',
    });
  });
});
