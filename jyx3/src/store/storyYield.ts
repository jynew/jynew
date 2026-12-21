import { unstable_NormalPriority, unstable_scheduleCallback } from 'scheduler';

/**
 * Keeps long story scripts from tripping React's nested-update limit.
 *
 * A script that awaits a long run of host calls which resolve at once (JYX2 光明顶 events 82 / 89 /
 * 90 await 50-120 `ctx.modifyEvent(...)` in a row) only ever waits on microtasks. Every store
 * update commits synchronously (zustand → useSyncExternalStore), and the Default-priority render
 * the views' effects schedule in between never gets a turn. React 19 counts each Sync commit that
 * leaves such work pending as a nested update and throws "Maximum update depth exceeded" (#185)
 * after 50, which aborts the script half way — before it turns off its auto trigger, so the scene
 * replays the whole event (the six-sects battle) every time it is entered.
 *
 * Every story host call counts here. Once too many ran without React catching up, the next
 * awaited host call waits until React's scheduler has run the work queued before it.
 */

/** Well below React's limit of 50 nested updates. */
export const STORY_UPDATES_BEFORE_YIELD = 20;

let updatesSinceSettle = 0;
let settlePending = false;

/**
 * Runs `cb` once the work React's scheduler already holds has run. React queues its Default
 * render as a Normal-priority scheduler task in a microtask after the commit that caused it, so
 * one hop could still run ahead of it; the second hop is queued behind it. Unlike a bare
 * MessageChannel/setTimeout macrotask this does not depend on the scheduler finishing its queue
 * within one 5 ms time slice, which slow (mobile) devices often miss.
 */
function afterReactSettles(cb: () => void): void {
  unstable_scheduleCallback(unstable_NormalPriority, () => {
    unstable_scheduleCallback(unstable_NormalPriority, () => {
      cb();
    });
  });
}

/** Counts one story host call (any call may update the store). */
export function countStoryUpdate(): void {
  updatesSinceSettle++;
  if (!settlePending) {
    settlePending = true;
    afterReactSettles(() => {
      settlePending = false;
      updatesSinceSettle = 0;
    });
  }
}

/** A promise to await when too many story updates ran without React catching up, else `undefined`. */
export function pendingStoryYield(): Promise<void> | undefined {
  if (updatesSinceSettle < STORY_UPDATES_BEFORE_YIELD) return undefined;
  return new Promise<void>((resolve) => afterReactSettles(resolve));
}

/** Counts one story update; returns a promise to await once too many ran without React catching up. */
export function yieldStoryIfBusy(): Promise<void> | undefined {
  countStoryUpdate();
  return pendingStoryYield();
}

/** Delays a host call's async result until React caught up, when too many updates ran without it. */
export function settleStoryResult<T>(result: Promise<T>): Promise<T> {
  return result.then((value) => {
    const wait = pendingStoryYield();
    return wait ? wait.then(() => value) : value;
  });
}
