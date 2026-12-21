import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  deleteProjectAssetFromDisk,
  deleteProjectFromDisk,
  isSafeRelativePath,
  listProjectModelAssetsOnDisk,
  readProjectAssetFromDisk,
  readProjectFromDisk,
  readWorkspaceStateFromDisk,
  scanLocalSourceDirectory,
  writeProjectAssetToDisk,
  writeProjectToDisk,
  writeWorkspaceStateToDisk,
} from '../../../scripts/localWorkspaceServer';
import {
  buildModCatalog,
  pruneDistForSelectedMods,
  writeModAssetManifests,
  type ModAssetManifestFile,
} from '../../../scripts/modBundleUtils';
import { serializeModToProjectFiles } from '../mod/modProjectFormat';
import { TEST_MOD } from './fixtures/testModFixture';
import { collectEnabledStoreMods, useModStore } from '../../store/modStore';
import {
  ALL_BUILTIN_MOD_KEYS,
  DEFAULT_BUILD_MOD_KEYS,
  parseSelectedModKeys,
} from '../store/builtinModsMeta';
import {
  canEditStoreMod,
  createClonedModPackage,
  isModSourceEditable,
  parseModSourcePayload,
  rewriteModAssetUrls,
  type ModSourceCatalog,
  type ResolvedStoreModItem,
} from '../store/modSourceSchema';
import {
  collectStoreFacets,
  DEFAULT_MOD_STORE_FILTER,
  filterAndSortStoreMods,
} from '../store/modStoreFilter';

describe('MOD Store & Multi-Source System', () => {
  it('parses build-time MOD keys with the default samples, aliases, all, and strict validation', () => {
    expect(parseSelectedModKeys(undefined, DEFAULT_BUILD_MOD_KEYS)).toEqual(['sample', 'autochess']);
    expect(parseSelectedModKeys('', DEFAULT_BUILD_MOD_KEYS)).toEqual(['sample', 'autochess']);
    expect(parseSelectedModKeys('sample, roguelike, jyx2')).toEqual([
      'sample',
      'roguelike',
      'jyx2',
    ]);
    expect(parseSelectedModKeys('ducheng;xiastart_roguelike;jyx2-remake')).toEqual([
      'sample',
      'roguelike',
      'jyx2',
    ]);
    expect(ALL_BUILTIN_MOD_KEYS).toEqual(['sample', 'roguelike', 'jyx2', 'autochess']);
    expect(parseSelectedModKeys('all')).toEqual(ALL_BUILTIN_MOD_KEYS);
    expect(parseSelectedModKeys('autochess,jianghu-auto-chess,江湖棋局')).toEqual(['autochess']);
    expect(() => parseSelectedModKeys('sample,nonexistent_mod')).toThrow(/未知 MOD 标识/);
  });

  it('parses remote catalog payloads, wraps single ModPackage files, and resolves relative URLs', () => {
    const rawCatalog = {
      schemaVersion: '1.0.0',
      sourceName: '社区镜像源',
      description: '测试多数据源',
      mods: [
        {
          id: 'mod-a',
          name: '笑傲江湖外传',
          category: 'wuxia',
          tags: ['剧情', '高自由度'],
          coverUrl: 'covers/mod-a.png',
          packageUrl: './packages/mod-a.jyx3mod.json',
          assetBaseUrl: './assets/',
          stats: { scenes: 10, characters: 30, skills: 20, items: 40, battles: 8, luaScripts: 25 },
        },
      ],
    };

    const parsed = parseModSourcePayload(
      rawCatalog,
      'https://cdn.example.com/jyx3/catalog.json'
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.catalog.mods[0].coverUrl).toBe(
        'https://cdn.example.com/jyx3/covers/mod-a.png'
      );
      expect(parsed.catalog.mods[0].packageUrl).toBe(
        'https://cdn.example.com/jyx3/packages/mod-a.jyx3mod.json'
      );
      expect(parsed.catalog.mods[0].assetBaseUrl).toBe(
        'https://cdn.example.com/jyx3/assets/'
      );
    }

    const wrapped = parseModSourcePayload(
      TEST_MOD,
      'https://cdn.example.com/custom/test.jyx3mod.json'
    );
    expect(wrapped.ok).toBe(true);
    if (wrapped.ok) {
      expect(wrapped.singleModPackage?.meta.id).toBe(TEST_MOD.meta.id);
      expect(wrapped.catalog.mods).toHaveLength(1);
      expect(wrapped.catalog.mods[0].stats?.scenes).toBe(TEST_MOD.scenes.length);
    }

    const bad = parseModSourcePayload({ foo: 'bar' });
    expect(bad.ok).toBe(false);
  });

  it('rewrites relative asset URLs inside remote ModPackage payloads', () => {
    const modClone = structuredClone(TEST_MOD);
    modClone.jyx2Meta = {
      assetHeadPrefix: 'head',
      titleBgUrl: '/assets/jyx2/ui/sample-bg.png',
      moneyItemId: '174',
      worldMapSceneId: 'qingyun_village',
      titleMusicId: '16',
      defaultRoleName: '莫穿林',
      useJyx2Roller: false,
    };
    modClone.scenes[0].sceneGltfUrl = '/assets/jyx2-3d/scenes/sample/0.glb';
    modClone.characters[0].gltfUrl = '/assets/jyx2-3d/models/hero.glb';

    const rewritten = rewriteModAssetUrls(modClone, 'https://mirror.example.com/bundle/');
    expect(rewritten.jyx2Meta?.titleBgUrl).toBe(
      'https://mirror.example.com/assets/jyx2/ui/sample-bg.png'
    );
    expect(rewritten.scenes[0].sceneGltfUrl).toBe(
      'https://mirror.example.com/assets/jyx2-3d/scenes/sample/0.glb'
    );
    expect(rewritten.characters[0].gltfUrl).toBe(
      'https://mirror.example.com/assets/jyx2-3d/models/hero.glb'
    );
  });

  it('filters and sorts MOD store items across category, source, tags, favorites, saves, and query', () => {
    const items: ResolvedStoreModItem[] = [
      {
        key: 'builtin::sample',
        sourceId: 'builtin',
        sourceName: '官方内置源',
        sourceKind: 'builtin',
        isFavorite: true,
        saveCount: 2,
        lastPlayedAt: '2026-12-16T01:00:00Z',
        entry: {
          id: 'sample',
          name: '渡城残魂传',
          subtitle: '剧情推理',
          description: '莫穿林破案',
          version: '1.0.0',
          author: 'qige2016',
          category: 'wuxia',
          tags: ['剧情', '官方默认'],
          stats: { scenes: 21, characters: 61, skills: 29, items: 75, battles: 27, luaScripts: 249 },
        },
      },
      {
        key: 'remote::roguelike',
        sourceId: 'community-src',
        sourceName: '社区肉鸽源',
        sourceKind: 'remote',
        isFavorite: false,
        saveCount: 0,
        entry: {
          id: 'roguelike',
          name: '无限肉鸽武侠 DEMO',
          subtitle: '爬塔挑战',
          description: '自动战斗 build 构筑',
          version: '1.0.0',
          author: '知大虾',
          category: 'roguelike',
          tags: ['Roguelike', '自动战斗'],
          stats: { scenes: 1, characters: 320, skills: 98, items: 200, battles: 26, luaScripts: 2 },
        },
      },
    ];

    const facets = collectStoreFacets(items);
    expect(facets.totalCount).toBe(2);
    expect(facets.favoritesCount).toBe(1);
    expect(facets.withSavesCount).toBe(1);
    expect(facets.sources).toHaveLength(2);

    expect(
      filterAndSortStoreMods(items, { ...DEFAULT_MOD_STORE_FILTER, category: 'roguelike' }).map(
        (i) => i.entry.id
      )
    ).toEqual(['roguelike']);

    expect(
      filterAndSortStoreMods(items, {
        ...DEFAULT_MOD_STORE_FILTER,
        sourceIds: ['community-src'],
      }).map((i) => i.entry.id)
    ).toEqual(['roguelike']);

    expect(
      filterAndSortStoreMods(items, {
        ...DEFAULT_MOD_STORE_FILTER,
        favoritesOnly: true,
        withSavesOnly: true,
      }).map((i) => i.entry.id)
    ).toEqual(['sample']);

    expect(
      filterAndSortStoreMods(items, { ...DEFAULT_MOD_STORE_FILTER, query: '莫穿林' }).map(
        (i) => i.entry.id
      )
    ).toEqual(['sample']);
  });

  it('manages custom inline-json sources, favorites, toggle enable, export/import in useModStore', async () => {
    const customCatalog: ModSourceCatalog = {
      schemaVersion: '1.0.0',
      sourceName: '测试江湖社区源',
      description: '包含两个自制模组',
      mods: [
        {
          id: 'test-mod-1',
          name: '独孤九剑传',
          subtitle: '测试剑法剧情',
          description: '测试模组 1',
          version: '1.0.0',
          author: '测试作者',
          category: 'wuxia',
          tags: ['剑修', '测试源'],
          inlinePackage: TEST_MOD,
        },
        {
          id: 'test-mod-2',
          name: '侠客肉鸽试炼',
          subtitle: '测试肉鸽',
          description: '测试模组 2',
          version: '1.0.0',
          author: '测试作者',
          category: 'roguelike',
          tags: ['Roguelike', '测试源'],
          inlinePackage: TEST_MOD,
        },
      ],
    };

    const st = useModStore.getState();
    const res = st.addInlineJsonSource({
      name: '测试江湖社区源',
      rawJson: JSON.stringify(customCatalog),
    });
    expect(res.ok).toBe(true);
    const sid = res.sourceId!;

    let items = collectEnabledStoreMods(
      useModStore.getState().sources,
      useModStore.getState().prefs,
      {}
    );
    expect(items.filter((i) => i.sourceId === sid)).toHaveLength(2);

    useModStore.getState().toggleFavorite('test-mod-1');
    expect(useModStore.getState().prefs.favorites).toContain('test-mod-1');

    // Disable source hides its mods cleanly without deleting subscription
    useModStore.getState().toggleSourceEnabled(sid);
    items = collectEnabledStoreMods(
      useModStore.getState().sources,
      useModStore.getState().prefs,
      {}
    );
    expect(items.filter((i) => i.sourceId === sid)).toHaveLength(0);

    // Update source metadata and inline JSON payload (CRUD edit)
    const updatedCatalog: ModSourceCatalog = {
      ...customCatalog,
      sourceName: '测试江湖社区源（已修改）',
      mods: [customCatalog.mods[0]],
    };
    const badUpdate = await useModStore.getState().updateSourceMeta(sid, {
      rawJson: '{ not valid json',
    });
    expect(badUpdate.ok).toBe(false);

    const okUpdate = await useModStore.getState().updateSourceMeta(sid, {
      name: '测试江湖社区源（已修改）',
      description: '更新后的备注',
      rawJson: JSON.stringify(updatedCatalog),
    });
    expect(okUpdate.ok).toBe(true);
    const edited = useModStore.getState().sources.find((s) => s.config.id === sid);
    expect(edited?.config.name).toBe('测试江湖社区源（已修改）');
    expect(edited?.config.description).toBe('更新后的备注');
    expect(edited?.mods).toHaveLength(1);

    // Export and remove source, then re-import
    useModStore.getState().toggleSourceEnabled(sid);
    const exported = useModStore.getState().exportSourcesJson();
    useModStore.getState().removeSource(sid);
    expect(useModStore.getState().sources.some((s) => s.config.id === sid)).toBe(false);

    const impRes = await useModStore.getState().importSourcesJson(exported);
    expect(impRes.ok).toBe(true);
    expect(impRes.added).toBe(1);
    const reimported = useModStore
      .getState()
      .sources.find((s) => s.config.name === '测试江湖社区源（已修改）');
    expect(reimported?.mods).toHaveLength(1);
    if (reimported) {
      useModStore.getState().removeSource(reimported.config.id);
    }
  });

  it('builds selected catalog and prunes unselected dist assets cleanly', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-bundle-test-'));
    try {
      const publicDir = path.join(tmpRoot, 'public');
      fs.mkdirSync(path.join(publicDir, 'mods'), { recursive: true });
      fs.writeFileSync(path.join(publicDir, 'mods', 'sample.json'), JSON.stringify(TEST_MOD));
      fs.writeFileSync(path.join(publicDir, 'mods', 'roguelike.json'), JSON.stringify(TEST_MOD));
      fs.writeFileSync(path.join(publicDir, 'mods', 'jyx2.json'), JSON.stringify(TEST_MOD));

      fs.writeFileSync(path.join(publicDir, 'mods', 'autochess.json'), JSON.stringify(TEST_MOD));
      // Both samples are available without --mods.
      const catDefault = buildModCatalog({ publicDir });
      expect(catDefault.mods.map((m) => m.id)).toEqual(['jyx2-sample-ducheng', 'jianghu-auto-chess']);

      // Multi catalog -> sample, roguelike, jyx2
      const catAll = buildModCatalog({
        publicDir,
        selectedKeys: ['sample', 'roguelike', 'jyx2'],
      });
      expect(catAll.mods.map((m) => m.id)).toEqual([
        'jyx2-sample-ducheng',
        'xiastart-roguelike',
        'jyx2-remake',
      ]);

      // Helper to populate a fake dist folder
      const seedDist = (name: string) => {
        const d = path.join(tmpRoot, name);
        fs.mkdirSync(path.join(d, 'mods'), { recursive: true });
        fs.mkdirSync(path.join(d, 'assets', 'jyx2-3d', 'scenes', 'sample'), { recursive: true });
        fs.mkdirSync(path.join(d, 'assets', 'jyx2-3d', 'scenes', 'jyx2'), { recursive: true });
        fs.mkdirSync(path.join(d, 'assets', 'jyx2-3d', 'scenes', 'xiastart_roguelike'), {
          recursive: true,
        });
        fs.mkdirSync(path.join(d, 'assets', 'jyx2', 'sample-head'), { recursive: true });
        fs.mkdirSync(path.join(d, 'assets', 'jyx2', 'roguelike-head'), { recursive: true });
        fs.mkdirSync(path.join(d, 'assets', 'jyx2', 'ui'), { recursive: true });

        for (const f of ['sample.json', 'roguelike.json', 'jyx2.json', 'autochess.json']) {
          fs.writeFileSync(path.join(d, 'mods', f), '{}');
        }
        fs.writeFileSync(path.join(d, 'assets', 'jyx2', 'ui', 'roguelike-bg.png'), 'x');
        fs.mkdirSync(path.join(d, 'assets', 'mods'));
        fs.writeFileSync(path.join(d, 'assets', 'mods', 'autochess-banner.webp'), 'x');
        for (const scene of ['00_mochuanlinju.glb', '00_mochuanlinju.meta.json', '00_mochuanlinju.splat0.png',
          '00_Battle.glb', '00_Battle.meta.json', '00_Battle.splat0.png',
          '02_wanzhushuyuan.glb', '19_wujifang.glb', '1000_daditu.glb']) {
          fs.writeFileSync(path.join(d, 'assets', 'jyx2-3d', 'scenes', 'sample', scene), 'x');
        }
        fs.writeFileSync(
          path.join(d, 'assets', 'jyx2-3d', 'scenes', 'xiastart_roguelike', '0_wumingshangu.glb'),
          'x'
        );
        fs.writeFileSync(
          path.join(d, 'assets', 'jyx2-3d', 'scenes', 'jyx2', '70_xiaoxiamiju.glb'),
          'x'
        );
        fs.writeFileSync(
          path.join(d, 'assets', 'jyx2-3d', 'scenes', 'jyx2', 'Jyx2Battle_0.glb'),
          'x'
        );
        return d;
      };

      // 1) sample-only build prunes jyx2 + roguelike
      const d1 = seedDist('dist-sample');
      pruneDistForSelectedMods(d1, ['sample']);
      expect(fs.existsSync(path.join(d1, 'mods', 'sample.json'))).toBe(true);
      expect(fs.existsSync(path.join(d1, 'mods', 'roguelike.json'))).toBe(false);
      expect(fs.existsSync(path.join(d1, 'mods', 'jyx2.json'))).toBe(false);
      expect(fs.existsSync(path.join(d1, 'assets', 'jyx2-3d', 'scenes', 'jyx2'))).toBe(false);
      expect(
        fs.existsSync(path.join(d1, 'assets', 'jyx2-3d', 'scenes', 'xiastart_roguelike'))
      ).toBe(false);
      expect(fs.existsSync(path.join(d1, 'assets', 'jyx2-3d', 'scenes', 'sample'))).toBe(true);

      // 2) sample + roguelike keeps xiastart_roguelike + Jyx2Battle_0.glb and prunes non-battle jyx2 maps
      const d2 = seedDist('dist-rogue');
      pruneDistForSelectedMods(d2, ['sample', 'roguelike']);
      expect(fs.existsSync(path.join(d2, 'mods', 'roguelike.json'))).toBe(true);
      expect(fs.existsSync(path.join(d2, 'mods', 'jyx2.json'))).toBe(false);
      expect(
        fs.existsSync(
          path.join(d2, 'assets', 'jyx2-3d', 'scenes', 'xiastart_roguelike', '0_wumingshangu.glb')
        )
      ).toBe(true);
      expect(
        fs.existsSync(path.join(d2, 'assets', 'jyx2-3d', 'scenes', 'jyx2', 'Jyx2Battle_0.glb'))
      ).toBe(true);
      expect(
        fs.existsSync(
          path.join(d2, 'assets', 'jyx2-3d', 'scenes', 'jyx2', '70_xiaoxiamiju.glb')
        )
      ).toBe(false);

      // 3) Full-download manifests list exactly what a single-MOD build would ship, page included
      const d3 = seedDist('dist-manifest');
      fs.writeFileSync(path.join(d3, 'index.html'), '<html>');
      fs.writeFileSync(path.join(d3, '404.html'), '<html>');
      fs.writeFileSync(path.join(d3, 'assets', 'index-abc.js'), 'js');
      fs.writeFileSync(path.join(d3, 'mods', 'catalog.json'), '{}');
      const res = writeModAssetManifests(d3, ALL_BUILTIN_MOD_KEYS);
      expect(res.manifests).toEqual([
        'mods/core.assets.json',
        'mods/sample.assets.json',
        'mods/roguelike.assets.json',
        'mods/jyx2.assets.json',
        'mods/autochess.assets.json',
      ]);
      const read = (key: string) =>
        JSON.parse(fs.readFileSync(path.join(d3, 'mods', `${key}.assets.json`), 'utf-8')) as ModAssetManifestFile;
      const paths = (key: string) => read(key).files.map((f) => f[0]);
      expect(paths('core')).toEqual(['assets/index-abc.js', 'index.html', 'mods/catalog.json']);
      expect(paths('autochess')).toEqual(expect.arrayContaining([
        'mods/autochess.json', 'assets/mods/autochess-banner.webp',
        'assets/jyx2-3d/scenes/sample/00_mochuanlinju.glb',
        'assets/jyx2-3d/scenes/sample/00_mochuanlinju.meta.json',
        'assets/jyx2-3d/scenes/sample/00_mochuanlinju.splat0.png',
        'assets/jyx2-3d/scenes/sample/00_Battle.glb',
        'assets/jyx2-3d/scenes/sample/00_Battle.meta.json',
        'assets/jyx2-3d/scenes/sample/00_Battle.splat0.png',
        'assets/jyx2-3d/scenes/sample/02_wanzhushuyuan.glb',
        'assets/jyx2-3d/scenes/sample/19_wujifang.glb',
      ]));
      expect(paths('autochess')).not.toContain('assets/jyx2-3d/scenes/sample/1000_daditu.glb');
      expect(paths('autochess')).not.toContain('mods/sample.json');
      expect(paths('sample')).not.toContain('assets/mods/autochess-banner.webp');
      expect(paths('sample')).not.toContain('mods/autochess.json');
      expect(paths('sample')).toContain('mods/sample.json');
      expect(paths('sample')).not.toContain('mods/jyx2.json');
      expect(paths('sample')).not.toContain('404.html');
      expect(paths('roguelike')).toContain('assets/jyx2-3d/scenes/jyx2/Jyx2Battle_0.glb');
      expect(paths('roguelike')).toContain('assets/jyx2-3d/scenes/xiastart_roguelike/0_wumingshangu.glb');
      expect(paths('roguelike')).not.toContain('assets/jyx2-3d/scenes/jyx2/70_xiaoxiamiju.glb');
      expect(paths('jyx2')).toContain('assets/jyx2-3d/scenes/jyx2/70_xiaoxiamiju.glb');
      expect(paths('jyx2')).not.toContain('assets/jyx2/ui/roguelike-bg.png');
      const sample = read('sample');
      expect(sample.buildId).toBe(read('jyx2').buildId);
      expect(sample.totalBytes).toBe(sample.files.reduce((n, f) => n + f[1], 0));
      expect(sample.files.find((f) => f[0] === 'index.html')?.[2]).toMatch(/^[0-9a-f]{16}$/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('enforces clone-only policy for online/builtin sources and editable policy for local sources', () => {
    expect(isModSourceEditable('remote')).toBe(false);
    expect(isModSourceEditable('remote', true)).toBe(false);
    expect(isModSourceEditable('builtin')).toBe(false);
    expect(isModSourceEditable('inline-json')).toBe(false);
    expect(isModSourceEditable('local')).toBe(true);
    expect(isModSourceEditable('local-dir')).toBe(true);
    expect(isModSourceEditable('local-dir', false)).toBe(false);

    const remoteItem: ResolvedStoreModItem = {
      key: 'r::m1',
      sourceId: 'r',
      sourceName: '在线源',
      sourceKind: 'remote',
      isFavorite: false,
      saveCount: 0,
      entry: {
        id: 'm1',
        name: '在线MOD',
        subtitle: '',
        description: '',
        version: '1.0.0',
        author: 'A',
        category: 'wuxia',
        tags: [],
        writable: true,
      },
    };
    expect(canEditStoreMod(remoteItem)).toBe(false);

    const localDirItem: ResolvedStoreModItem = {
      ...remoteItem,
      key: 'ld::m1',
      sourceId: 'ld',
      sourceName: '本地目录',
      sourceKind: 'local-dir',
      entry: { ...remoteItem.entry, writable: true },
    };
    expect(canEditStoreMod(localDirItem)).toBe(true);

    const cloned = createClonedModPackage(TEST_MOD, {
      newId: 'My Clone MOD!',
      newName: '我的魔改版',
      newAuthor: 'PlayerOne',
      assetBaseUrl: 'https://cdn.example.com/jyx3/',
    });
    expect(cloned.meta.id).toBe('my-clone-mod');
    expect(cloned.meta.name).toBe('我的魔改版');
    expect(cloned.meta.author).toBe('PlayerOne');
    expect(cloned.meta.tags).toContain('本地克隆');
    expect(cloned.jyx2Meta?.assetBaseUrl).toBe('https://cdn.example.com/jyx3/');
    expect(cloned).not.toBe(TEST_MOD);
  });

  it('writes, reads, prunes, scans, and guards local disk MOD projects', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-local-ws-'));
    try {
      expect(isSafeRelativePath('scenes/a.scene.json')).toBe(true);
      expect(isSafeRelativePath('../escape.txt')).toBe(false);
      expect(isSafeRelativePath('/abs/path.txt')).toBe(false);
      expect(isSafeRelativePath('C:\\win\\path.txt')).toBe(false);

      const nestedDir = path.join(tmpRoot, 'nested', 'missing-parent', 'auto-created');
      const files = serializeModToProjectFiles(structuredClone(TEST_MOD));
      writeProjectToDisk(nestedDir, files, true);
      expect(fs.existsSync(path.join(nestedDir, 'mod.manifest.json'))).toBe(true);

      const projDir = path.join(tmpRoot, 'my-proj');
      writeProjectToDisk(projDir, files, true);
      fs.writeFileSync(path.join(projDir, 'notes.txt'), 'keep me');

      // Writing an updated file set without one scene should prune the stale scene while keeping notes.txt
      const smallerMod = structuredClone(TEST_MOD);
      smallerMod.scenes = [smallerMod.scenes[0]];
      const smallerFiles = serializeModToProjectFiles(smallerMod);
      writeProjectToDisk(projDir, smallerFiles, true);

      const readBack = readProjectFromDisk(projDir);
      expect(readBack.format).toBe('directory');
      expect(Object.keys(readBack.files).filter((k) => k.startsWith('scenes/'))).toHaveLength(1);
      expect(fs.existsSync(path.join(projDir, 'notes.txt'))).toBe(true);

      // Path traversal must throw
      expect(() =>
        writeProjectToDisk(projDir, { '../outside.txt': 'evil' }, false)
      ).toThrow();

      // Add a single-file mod alongside projDir and scan parent dir
      const singleMod = structuredClone(TEST_MOD);
      singleMod.meta.id = 'single-file-mod';
      singleMod.meta.name = '单文件本地MOD';
      fs.writeFileSync(
        path.join(tmpRoot, 'single.jyx3mod.json'),
        JSON.stringify(singleMod, null, 2)
      );

      const scan = scanLocalSourceDirectory(tmpRoot);
      expect(scan.ok).toBe(true);
      expect(scan.mods.map((m) => m.id).sort()).toEqual([
        'azure-cloud-chronicles',
        'single-file-mod',
      ]);
      expect(scan.mods.every((m) => m.writable === true)).toBe(true);

      // Guarded deletion refuses arbitrary directory without marker
      const unguardedDir = path.join(tmpRoot, 'random-dir');
      fs.mkdirSync(unguardedDir);
      expect(() => deleteProjectFromDisk(unguardedDir)).toThrow(/安全保护/);

      // Guarded deletion removes valid project dir
      expect(deleteProjectFromDisk(projDir).deleted).toBe(true);
      expect(fs.existsSync(projDir)).toBe(false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('writes, reads, lists, serves MIME types, and guards local project 3D model assets', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-local-assets-'));
    try {
      const projDir = path.join(tmpRoot, 'asset-proj');
      const files = serializeModToProjectFiles(structuredClone(TEST_MOD));
      writeProjectToDisk(projDir, files, true);

      const glbBytes = Buffer.from([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
      const fbxBytes = Buffer.from('Kaydara FBX Binary  \0');
      const objBytes = Buffer.from('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n', 'utf-8');
      const texBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

      const glbWrite = writeProjectAssetToDisk(projDir, 'assets/models/sword.glb', glbBytes);
      expect(glbWrite).toEqual({ relPath: 'assets/models/sword.glb', sizeBytes: glbBytes.byteLength });
      writeProjectAssetToDisk(projDir, 'assets/models/chars/hero.fbx', fbxBytes);
      writeProjectAssetToDisk(projDir, 'assets/models/crate.obj', objBytes);
      writeProjectAssetToDisk(projDir, 'assets/models/crate.png', texBytes);

      const glbRead = readProjectAssetFromDisk(projDir, 'assets/models/sword.glb');
      expect(glbRead.buffer.equals(glbBytes)).toBe(true);
      expect(glbRead.contentType).toBe('model/gltf-binary');

      const objRead = readProjectAssetFromDisk(projDir, 'assets/models/crate.obj');
      expect(objRead.contentType).toContain('text/plain');

      // Only model extensions (.glb/.gltf/.fbx/.obj) should appear in listProjectModelAssetsOnDisk
      const listed = listProjectModelAssetsOnDisk(projDir);
      expect(listed.map((a) => a.path)).toEqual([
        'assets/models/chars/hero.fbx',
        'assets/models/crate.obj',
        'assets/models/sword.glb',
      ]);

      const projRead = readProjectFromDisk(projDir);
      expect(projRead.discoveredAssets?.map((a) => a.path)).toEqual([
        'assets/models/chars/hero.fbx',
        'assets/models/crate.obj',
        'assets/models/sword.glb',
      ]);

      // Reject traversal or non-assets/ paths
      expect(() => writeProjectAssetToDisk(projDir, '../evil.glb', glbBytes)).toThrow();
      expect(() => writeProjectAssetToDisk(projDir, 'scenes/evil.glb', glbBytes)).toThrow();
      expect(() => readProjectAssetFromDisk(projDir, 'mod.manifest.json')).toThrow();
      expect(() => deleteProjectAssetFromDisk(projDir, 'scenes/qingyun_village.scene.json')).toThrow();

      expect(deleteProjectAssetFromDisk(projDir, 'assets/models/sword.glb')).toEqual({ deleted: true });
      expect(deleteProjectAssetFromDisk(projDir, 'assets/models/sword.glb')).toEqual({ deleted: false });
      expect(listProjectModelAssetsOnDisk(projDir).map((a) => a.path)).toEqual([
        'assets/models/chars/hero.fbx',
        'assets/models/crate.obj',
      ]);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('persists and restores user local MOD sources & recent project paths on disk', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-ws-state-'));
    try {
      const stateFile = path.join(tmpRoot, 'workspace-state.json');
      expect(readWorkspaceStateFromDisk(stateFile).userSources).toEqual([]);

      writeWorkspaceStateToDisk(
        {
          userSources: [
            {
              id: 'src_local_test',
              name: '我的本地 MOD 库',
              kind: 'local-dir',
              enabled: true,
              localPath: 'D:\\Mods\\MyWuxia',
              description: '测试持久化',
              addedAt: '2026-12-16T00:00:00.000Z',
            },
          ],
          recentProjectPaths: ['D:\\Mods\\ProjectA'],
        },
        stateFile
      );

      // Partial update of recentProjectPaths should keep userSources intact
      writeWorkspaceStateToDisk(
        { recentProjectPaths: ['D:\\Mods\\ProjectB', 'D:\\Mods\\ProjectA'] },
        stateFile
      );

      const loaded = readWorkspaceStateFromDisk(stateFile);
      expect(loaded.userSources).toHaveLength(1);
      expect(loaded.userSources[0].localPath).toBe('D:\\Mods\\MyWuxia');
      expect(loaded.recentProjectPaths).toEqual(['D:\\Mods\\ProjectB', 'D:\\Mods\\ProjectA']);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
