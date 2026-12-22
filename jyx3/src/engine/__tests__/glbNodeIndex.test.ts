import { describe, expect, it } from 'vitest';
import { createGlbPathMatcher, matchesGlbPath } from '../core/glbNodeIndex';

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
});
