/**
 * Plumbing behind awaitable MOD panels: `await sdk.ui.openPanel(id)` / `await ctx.openPanel(id)`
 * resolve with the value passed to `sdk.ui.closePanel(id, result)` once the panel leaves the screen
 * (closed by the MOD, by the player, replaced by another panel or dropped by a session reset).
 * Pure TS so the store, the headless runtime adapter and tests share one implementation.
 */
export interface PanelResultBroker {
  /** Promise that settles when `panelId` closes. */
  wait: (panelId: string) => Promise<unknown>;
  /** Remembers the value the next settle of `panelId` hands to its waiters. */
  setResult: (panelId: string, result: unknown) => void;
  /** Resolves every waiter of `panelId` with its stored result (or `undefined`). */
  settle: (panelId: string) => void;
  /** Resolves every waiter of every panel (session reset). */
  settleAll: () => void;
  /** Number of callers still waiting on `panelId`. */
  pendingCount: (panelId: string) => number;
}

export function createPanelResultBroker(): PanelResultBroker {
  const waiters = new Map<string, Array<(result: unknown) => void>>();
  const results = new Map<string, unknown>();

  const settle = (panelId: string) => {
    const list = waiters.get(panelId);
    const result = results.get(panelId);
    waiters.delete(panelId);
    results.delete(panelId);
    for (const resolve of list ?? []) {
      try {
        resolve(result);
      } catch {
        // a resolver never throws; guard anyway so one waiter cannot block the rest
      }
    }
  };

  return {
    wait: (panelId) =>
      new Promise<unknown>((resolve) => {
        const list = waiters.get(panelId) ?? [];
        list.push(resolve);
        waiters.set(panelId, list);
      }),
    setResult: (panelId, result) => {
      results.set(panelId, result);
    },
    settle,
    settleAll: () => {
      for (const id of Array.from(new Set([...waiters.keys(), ...results.keys()]))) settle(id);
    },
    pendingCount: (panelId) => waiters.get(panelId)?.length ?? 0,
  };
}
