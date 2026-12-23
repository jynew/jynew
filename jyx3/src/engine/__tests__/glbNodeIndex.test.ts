import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGlbPathMatcher, indexGlbNodePaths, matchesGlbPath } from '../core/glbNodeIndex';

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
});
