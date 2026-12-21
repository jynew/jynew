import { describe, expect, it } from 'vitest';
import { unstable_NormalPriority, unstable_scheduleCallback } from 'scheduler';
import {
  countStoryUpdate,
  settleStoryResult,
  STORY_UPDATES_BEFORE_YIELD,
  yieldStoryIfBusy,
} from '../../store/storyYield';

const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('yieldStoryIfBusy', () => {
  it('lets React catch up during a long run of awaited story updates', async () => {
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
    // Never more than 20 updates without a pause, far below React's 50 nested-update limit.
    expect(yields[0]).toBeLessThan(STORY_UPDATES_BEFORE_YIELD);
    for (let k = 1; k < yields.length; k++) {
      expect(yields[k] - yields[k - 1]).toBeLessThanOrEqual(STORY_UPDATES_BEFORE_YIELD);
    }
  });

  it('does not delay scripts that already reach a macrotask between updates', async () => {
    await macrotask();
    for (let i = 0; i < 60; i++) {
      expect(yieldStoryIfBusy()).toBeUndefined();
      await macrotask();
    }
  });

  it('pauses async host results until the render React queued has run', async () => {
    await macrotask();
    // Mirrors JYX2 光明顶 event 90: sync host calls mixed with awaited ones that resolve at once.
    // Model React: each store update commits in a microtask; the commit's effects queue a
    // Default render as a Normal-priority scheduler task (again from a microtask), and every
    // commit while that render is still pending counts as a nested update.
    let renderPending = false;
    let nested = 0;
    let maxNested = 0;
    const commit = () =>
      queueMicrotask(() => {
        nested = renderPending ? nested + 1 : 0;
        maxNested = Math.max(maxNested, nested);
        if (renderPending) return;
        renderPending = true;
        queueMicrotask(() =>
          unstable_scheduleCallback(unstable_NormalPriority, () => {
            renderPending = false;
            nested = 0;
          })
        );
      });
    for (let i = 0; i < 200; i++) {
      countStoryUpdate(); // e.g. ctx.replaceSceneObject(...)
      countStoryUpdate(); // the awaited host call itself
      commit();
      const value = await settleStoryResult(Promise.resolve(i));
      expect(value).toBe(i);
    }
    expect(maxNested).toBeLessThanOrEqual(STORY_UPDATES_BEFORE_YIELD);
  });
});
