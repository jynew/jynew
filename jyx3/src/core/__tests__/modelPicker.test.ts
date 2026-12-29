import { describe, expect, it } from 'vitest';
import {
  buildModelFolderTree,
  extractModelFolderPath,
  filterModelPickerItems,
  inferModelPickerFormat,
  pushRecentModelUrl,
  toggleFavoriteModelUrl,
  type ModelPickerItem,
} from '../editor/modelPicker';

const SAMPLE_ITEMS: ModelPickerItem[] = [
  {
    key: 'local:assets/models/npc/shaolin/monk.glb',
    url: 'assets/models/npc/shaolin/monk.glb',
    name: '少林高僧',
    source: 'imported',
    category: 'character',
    format: 'glb',
    collection: '少林人物',
    folderPath: 'assets/models/npc/shaolin',
    assetId: 'a1',
  },
  {
    key: 'local:assets/models/props/pine.fbx',
    url: 'assets/models/props/pine.fbx',
    name: '苍松古树',
    source: 'imported',
    category: 'prop',
    format: 'fbx',
    collection: '植被景物',
    folderPath: 'assets/models/props',
    assetId: 'a2',
  },
  {
    key: 'builtin:prefab:xiaolongnv',
    url: '/assets/jyx2-3d/characters/xiaolongnv.glb',
    name: '小龙女',
    source: 'builtin',
    category: 'character',
    format: 'glb',
    collection: '系统自带',
    folderPath: 'builtin/characters',
    builtinCollectionKey: 'builtin:prefab:xiaolongnv',
  },
  {
    key: 'builtin:scene:/assets/jyx2-3d/scenes/heimuya.glb',
    url: '/assets/jyx2-3d/scenes/heimuya.glb',
    name: '黑木崖',
    source: 'builtin',
    category: 'scene',
    format: 'glb',
    collection: '系统自带',
    folderPath: 'builtin/scenes/explore',
    builtinCollectionKey: 'builtin:scene:/assets/jyx2-3d/scenes/heimuya.glb',
  },
];

describe('modelPicker helpers (#1558)', () => {
  it('extracts normalized folder path and infers model format cleanly', () => {
    expect(extractModelFolderPath('assets/models/npc/shaolin/monk.glb')).toBe(
      'assets/models/npc/shaolin'
    );
    expect(extractModelFolderPath('/assets/jyx2-3d/props/tree.fbx#Node1?v=2')).toBe(
      'assets/jyx2-3d/props'
    );
    expect(inferModelPickerFormat('/assets/a/b.FBX#mesh')).toBe('fbx');
    expect(inferModelPickerFormat('assets/models/foo.obj', 'OBJ')).toBe('obj');
  });

  it('builds hierarchical folder tree with recursive item counts', () => {
    const tree = buildModelFolderTree(SAMPLE_ITEMS);
    expect(tree.map((n) => n.name)).toEqual(['assets', 'builtin']);
    const assetsNode = tree[0];
    expect(assetsNode.count).toBe(2);
    expect(assetsNode.children[0].path).toBe('assets/models');
    expect(assetsNode.children[0].count).toBe(2);
    expect(assetsNode.children[0].children.map((c) => c.name)).toEqual(['npc', 'props']);
  });

  it('filters by multi-token keyword across name, path, format, and collection', () => {
    expect(filterModelPickerItems(SAMPLE_ITEMS, { query: 'fbx 植被' }).map((i) => i.name)).toEqual([
      '苍松古树',
    ]);
    expect(
      filterModelPickerItems(SAMPLE_ITEMS, { query: 'shaolin glb' }).map((i) => i.name)
    ).toEqual(['少林高僧']);
  });

  it('filters by collection, category, folder prefix, favorites, and preserves recency order', () => {
    expect(
      filterModelPickerItems(SAMPLE_ITEMS, { collection: '少林人物' }).map((i) => i.name)
    ).toEqual(['少林高僧']);

    expect(
      filterModelPickerItems(SAMPLE_ITEMS, { folderPath: 'assets/models' }).map((i) => i.name)
    ).toEqual(['少林高僧', '苍松古树']);

    const favs = new Set([SAMPLE_ITEMS[2].url]);
    expect(
      filterModelPickerItems(SAMPLE_ITEMS, { source: 'favorites', favorites: favs }).map(
        (i) => i.name
      )
    ).toEqual(['小龙女']);

    const recent = [SAMPLE_ITEMS[3].url, SAMPLE_ITEMS[0].url];
    expect(
      filterModelPickerItems(SAMPLE_ITEMS, { source: 'recent', recentUrls: recent }).map(
        (i) => i.name
      )
    ).toEqual(['黑木崖', '少林高僧']);
  });

  it('updates recent and favorite lists without duplicates', () => {
    let recent: string[] = [];
    recent = pushRecentModelUrl(recent, 'a.glb', 3);
    recent = pushRecentModelUrl(recent, 'b.glb', 3);
    recent = pushRecentModelUrl(recent, 'c.glb', 3);
    recent = pushRecentModelUrl(recent, 'a.glb', 3);
    expect(recent).toEqual(['a.glb', 'c.glb', 'b.glb']);
    recent = pushRecentModelUrl(recent, 'd.glb', 3);
    expect(recent).toEqual(['d.glb', 'a.glb', 'c.glb']);

    let favs: string[] = [];
    favs = toggleFavoriteModelUrl(favs, 'x.glb');
    expect(favs).toEqual(['x.glb']);
    favs = toggleFavoriteModelUrl(favs, 'x.glb');
    expect(favs).toEqual([]);
  });
});
