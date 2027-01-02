import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGlbPathMatcher, indexGlbNodePaths, matchesGlbPath } from '../core/glbNodeIndex';
import { applyOriginalGlbNodeNames } from '../core/AssetCache';

it('indexes shadow markers with the same numbered siblings and order as a full scan', () => {
  const paths = ['Level/Wall_2', 'Level/Wall', 'Level/Wall#3', 'Level/Wall_1#2', 'World/Wall', 'Level/Window'];
  const shadow = createGlbPathMatcher(paths, true);
  const exact = createGlbPathMatcher(paths);
  for (const query of ['Level/Wall', 'Level/Wall_2', 'Level/Wall#3', 'Level/Window']) {
    expect(shadow(query)).toEqual(paths.filter(path => matchesGlbPath(path, query)));
  }
  expect(exact('Level/Wall')).toEqual(['Level/Wall', 'Level/Wall#3']);
});

describe('glbNodeIndex path matching', () => {
  it('prefers exact matches over numeric-suffix siblings (Row 124)', () => {
    const matcher = createGlbPathMatcher([
      'Level/NPC/weiyixiao',
      'Level/NPC/weiyixiao_1',
      'Level/NPC/yintianzheng',
      'Level/NPC/yintianzheng_1',
    ]);
    expect(matcher('Level/NPC/weiyixiao')).toEqual(['Level/NPC/weiyixiao']);
    expect(matcher('Level/NPC/yintianzheng')).toEqual(['Level/NPC/yintianzheng']);
    expect(matcher('Level/NPC/weiyixiao_1')).toEqual(['Level/NPC/weiyixiao_1']);
  });

  it('still falls back to numeric-suffix deduplicated nodes when no exact match exists', () => {
    const matcher = createGlbPathMatcher(['Level/NPC/foo_1', 'Level/NPC/foo_2']);
    expect(matcher('Level/NPC/foo')).toEqual(['Level/NPC/foo_1', 'Level/NPC/foo_2']);
    expect(matchesGlbPath('Level/NPC/foo_1', 'Level/NPC/foo', false)).toBe(false);
    expect(matchesGlbPath('Level/NPC/foo_1', 'Level/NPC/foo', true)).toBe(true);
  });

  it('indexes GLTFLoader-renamed duplicate nodes by original glTF name (Row 167)', () => {
    const root = new THREE.Group();
    const level = new THREE.Group();
    level.name = 'Level';
    const others = new THREE.Group();
    others.name = 'Others';
    const chestA = new THREE.Group();
    chestA.name = 'Sark_1';
    const chestB = new THREE.Group();
    chestB.name = 'Sark_1_2';
    chestB.userData._jyx3OrigName = 'Sark_1';
    const independent = new THREE.Group();
    independent.name = 'Sark_1_3'; // No _jyx3OrigName -> genuinely distinct Unity name
    others.add(chestA, chestB, independent);
    level.add(others);
    root.add(level);

    const indexed = indexGlbNodePaths(root);
    const hits = indexed.nodesByPath.get('Level/Others/Sark_1') ?? [];
    expect(hits).toEqual([chestA, chestB]);
    expect(hits).not.toContain(independent);
  });

  it('ignores GLTFLoader shared-mesh association aliasing across distinct doors (Row 212)', () => {
    const root = new THREE.Group();
    const level = new THREE.Group();
    level.name = 'Level';
    const dynamic = new THREE.Group();
    dynamic.name = 'Dynamic';

    const door022 = new THREE.Group();
    door022.name = 'Door_022';
    const door0288 = new THREE.Group();
    door0288.name = 'Door_0288';
    const door026 = new THREE.Group();
    door026.name = 'Door_026';
    const door027 = new THREE.Group();
    door027.name = 'Door_027';
    const door028 = new THREE.Group();
    door028.name = 'Door_028';
    const distinctSibling = new THREE.Group();
    distinctSibling.name = 'Door_02_1';
    const baseDoor = new THREE.Group();
    baseDoor.name = 'Door_02';
    const sarkA = new THREE.Group();
    sarkA.name = 'Sark_1';
    const sarkB = new THREE.Group();
    sarkB.name = 'Sark_1_2'; // Not in jsonNodes -> genuine GLTFLoader dedup
    const guofu = new THREE.Group();
    guofu.name = THREE.PropertyBinding.sanitizeNodeName('郭芙 (2)');

    dynamic.add(door022, door0288, door026, door027, door028, baseDoor, distinctSibling, sarkA, sarkB, guofu);
    level.add(dynamic);
    root.add(level);

    const jsonNodes = [
      { name: 'Door_022' },
      { name: 'Door_0288' },
      { name: 'Door_026' },
      { name: 'Door_027' },
      { name: 'Door_028' },
      { name: 'Door_02' },
      { name: 'Door_02_1' },
      { name: 'Sark_1' },
      { name: '郭芙 (2)' },
    ];
    const associations = new Map<THREE.Object3D, { nodes?: number } | undefined>([
      [door022, { nodes: 4 }],
      [door0288, { nodes: 4 }],
      [door026, { nodes: 4 }],
      [door027, { nodes: 4 }],
      [door028, { nodes: 4 }],
      [baseDoor, { nodes: 5 }],
      [distinctSibling, { nodes: 5 }],
      [sarkA, { nodes: 7 }],
      [sarkB, { nodes: 7 }],
      [guofu, { nodes: 8 }],
    ]);

    applyOriginalGlbNodeNames(root, associations, jsonNodes);

    expect(door022.userData._jyx3OrigName).toBeUndefined();
    expect(door0288.userData._jyx3OrigName).toBeUndefined();
    expect(door026.userData._jyx3OrigName).toBeUndefined();
    expect(door027.userData._jyx3OrigName).toBeUndefined();
    expect(distinctSibling.userData._jyx3OrigName).toBeUndefined();
    expect(sarkB.userData._jyx3OrigName).toBe('Sark_1');
    expect(guofu.userData._jyx3OrigName).toBe('郭芙 (2)');

    const indexed = indexGlbNodePaths(root);
    expect(indexed.nodesByPath.get('Level/Dynamic/Door_028')).toEqual([door028]);
    expect(indexed.nodesByPath.get('Level/Dynamic/Door_026')).toEqual([door026]);
  });
});
