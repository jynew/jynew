import { describe, expect, it } from 'vitest';
import { createScreenLabelFeed } from './ScreenLabelsLayer';
import type { ScreenLabelItem } from '../../engine/SceneRenderer';

const label = (over: Partial<ScreenLabelItem> = {}): ScreenLabelItem =>
  ({ id: 'u1', x: 10, y: 20, title: '甲', kind: 'unit', team: 'player', hpPct: 1, ...over }) as ScreenLabelItem;

describe('screen label feed', () => {
  it('notifies only when a label actually changes (per-frame battle emits stay cheap)', () => {
    const feed = createScreenLabelFeed();
    let calls = 0;
    const off = feed.subscribe(() => calls++);
    feed.set([]);
    expect(calls).toBe(0);
    feed.set([label()]);
    expect(calls).toBe(1);
    feed.set([label()]); // same content, new objects
    expect(calls).toBe(1);
    feed.set([label({ x: 11 })]);
    feed.set([label({ x: 11, hpPct: 0.5 })]);
    expect(calls).toBe(3);
    expect(feed.get()[0].hpPct).toBe(0.5);
    off();
    feed.set([]);
    expect(calls).toBe(3);
    expect(feed.get()).toEqual([]);
  });
});
