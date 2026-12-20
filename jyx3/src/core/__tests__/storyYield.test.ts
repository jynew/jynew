import { describe, expect, it } from 'vitest';
import { yieldStoryIfBusy } from '../../store/gameStore';

const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('yieldStoryIfBusy', () => {
  it('lets the browser run a macrotask during a long run of awaited story updates', async () => {
    await macrotask();
    // Mirrors JYX2 光明顶 event 82: hundreds of `await ctx.modifyEvent(...)` in a row (issue #1532).
    const yields: number[] = [];
    for (let i = 0; i < 240; i++) {
      const wait = yieldStoryIfBusy();
      if (wait) {
        yields.push(i);
        await wait;
      } else {
        await undefined;
      }
    }
    expect(yields.length).toBeGreaterThan(0);
    // Never more than 20 updates without a macrotask, far below React's 50 nested-update limit.
    expect(yields[0]).toBeLessThan(20);
    for (let k = 1; k < yields.length; k++) expect(yields[k] - yields[k - 1]).toBeLessThanOrEqual(20);
  });

  it('does not delay scripts that already reach a macrotask between updates', async () => {
    await macrotask();
    for (let i = 0; i < 60; i++) {
      expect(yieldStoryIfBusy()).toBeUndefined();
      await macrotask();
    }
  });
});
