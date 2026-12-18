/**
 * Engine-level MOD overrides (design: `docs/ENGINE_MOD_PERMISSION_DESIGN.md` §5.1).
 *
 * Core functions that MODs with the `engine` permission may replace are wrapped once with
 * `overridable(name, impl)`. With no override registered the wrapper costs one Map lookup.
 * Overrides form a chain: each receives the call arguments and `next`, which runs the next
 * override (registered earlier) or finally the built-in implementation.
 *
 * Pure TypeScript: no DOM, React or Three.js, so it runs unchanged on Web, desktop, Android and
 * iOS (all share the same frontend bundle) as well as in Node/Vitest.
 */

/** Semantic version of the overridable surface. See §7 of the design doc for bump rules. */
export const ENGINE_API_VERSION = '1.0.0';

/**
 * Explicit whitelist of overridable core functions. Adding a name is a minor version bump;
 * changing the arguments, return type or meaning of an existing one is a major bump.
 */
export const ENGINE_OVERRIDE_NAMES = [
  // Battle (src/core/presets/classicWuxia/battleEngine.ts)
  'battle.createBattleState',
  'battle.buildTurnOrder',
  'battle.advanceTurn',
  'battle.getReachableCells',
  'battle.findPath',
  'battle.getAffectedCells',
  'battle.estimateSkillDamage',
  'battle.executeSkill',
  'battle.evaluateBattleStatus',
  'battle.computeBestAIAction',
  'battle.applyBattleVictoryRewards',
  // Role growth (src/core/presets/classicWuxia/roleLogic.ts)
  'rpg.expNeededForLevel',
  'rpg.limitRoleAttrs',
  'rpg.getEffectiveStats',
  'rpg.applyExpAndLevelUp',
  'rpg.canUseItem',
  'rpg.useItemOnRole',
  'rpg.restParty',
  // Events (src/core/events/eventRunner.ts, src/core/runtime/triggerResolver.ts)
  'events.executeNode',
  'events.parseTriggerRef',
  // Saves (src/store/gameStore.ts)
  'save.transformForWrite',
  'save.transformOnLoad',
] as const;

export type EngineOverrideName = (typeof ENGINE_OVERRIDE_NAMES)[number];

const OVERRIDE_NAME_SET: ReadonlySet<string> = new Set(ENGINE_OVERRIDE_NAMES);

export function isEngineOverrideName(name: string): name is EngineOverrideName {
  return OVERRIDE_NAME_SET.has(name);
}

/** An override: receives the original arguments and `next` (the rest of the chain). */
export type EngineOverrideFn<A extends unknown[] = unknown[], R = unknown> = (
  args: A,
  next: (...args: A) => R
) => R;

export interface EngineOverrideErrorInfo {
  name: EngineOverrideName;
  owner: string;
  error: unknown;
  /** True when the override was removed after too many consecutive failures. */
  disabled: boolean;
}

interface OverrideEntry {
  id: number;
  owner: string;
  fn: EngineOverrideFn;
  consecutiveFailures: number;
}

/** Consecutive throws after which an override is removed automatically. */
export const MAX_CONSECUTIVE_OVERRIDE_FAILURES = 20;

const chains = new Map<string, OverrideEntry[]>();
let nextEntryId = 1;
let errorListener: ((info: EngineOverrideErrorInfo) => void) | null = null;

/** Receives override failures (the TS MOD runtime routes them to the MOD log). */
export function setEngineOverrideErrorListener(fn: ((info: EngineOverrideErrorInfo) => void) | null): void {
  errorListener = fn;
}

function isPromiseLike(v: unknown): v is PromiseLike<unknown> {
  return Boolean(v) && typeof (v as { then?: unknown }).then === 'function';
}

function reportFailure(name: EngineOverrideName, entry: OverrideEntry, error: unknown): void {
  entry.consecutiveFailures += 1;
  const disabled = entry.consecutiveFailures >= MAX_CONSECUTIVE_OVERRIDE_FAILURES;
  if (disabled) removeEntry(name, entry.id);
  errorListener?.({ name, owner: entry.owner, error, disabled });
}

function removeEntry(name: string, id: number): boolean {
  const list = chains.get(name);
  if (!list) return false;
  const idx = list.findIndex((e) => e.id === id);
  if (idx < 0) return false;
  list.splice(idx, 1);
  if (list.length === 0) chains.delete(name);
  return true;
}

/**
 * Wraps a core function so engine MODs can replace it. Call sites must use the returned
 * wrapper (also for internal calls inside the same module) for overrides to take effect.
 */
export function overridable<A extends unknown[], R>(
  name: EngineOverrideName,
  impl: (...args: A) => R
): (...args: A) => R {
  const wrapped = (...args: A): R => {
    const list = chains.get(name);
    if (!list || list.length === 0) return impl(...args);
    // Snapshot so registrations during the call do not change this call's chain.
    const snapshot = list.slice();
    const run = (index: number, callArgs: A): R => {
      if (index < 0) return impl(...callArgs);
      const entry = snapshot[index];
      const next = (...nextArgs: A): R => run(index - 1, nextArgs);
      try {
        const out = entry.fn(callArgs, next as (...a: unknown[]) => unknown) as R;
        if (isPromiseLike(out)) {
          return Promise.resolve(out).then(
            (v) => {
              entry.consecutiveFailures = 0;
              return v;
            },
            (err: unknown) => {
              reportFailure(name, entry, err);
              return run(index - 1, callArgs);
            }
          ) as unknown as R;
        }
        entry.consecutiveFailures = 0;
        return out;
      } catch (err) {
        reportFailure(name, entry, err);
        return run(index - 1, callArgs);
      }
    };
    return run(snapshot.length - 1, args);
  };
  Object.defineProperty(wrapped, 'name', { value: impl.name || name });
  return wrapped;
}

/**
 * Registers an override owned by `owner` (a runtime instance id). The newest override runs
 * first. Returns a function that removes it.
 */
export function registerEngineOverride(
  name: string,
  fn: EngineOverrideFn,
  owner: string
): () => boolean {
  if (!isEngineOverrideName(name)) {
    throw new Error(`Unknown engine override "${name}"`);
  }
  if (typeof fn !== 'function') {
    throw new Error(`Engine override "${name}" must be a function`);
  }
  const entry: OverrideEntry = { id: nextEntryId++, owner, fn, consecutiveFailures: 0 };
  const list = chains.get(name) ?? [];
  list.push(entry);
  chains.set(name, list);
  return () => removeEntry(name, entry.id);
}

/** Removes every override registered by `owner`. Returns how many were removed. */
export function clearEngineOverrides(owner: string): number {
  let removed = 0;
  for (const [name, list] of [...chains.entries()]) {
    const kept = list.filter((e) => e.owner !== owner);
    removed += list.length - kept.length;
    if (kept.length === 0) chains.delete(name);
    else chains.set(name, kept);
  }
  return removed;
}

/** Names with at least one active override, with their owners (for diagnostics). */
export function listEngineOverrides(): Array<{ name: EngineOverrideName; owners: string[] }> {
  return [...chains.entries()].map(([name, list]) => ({
    name: name as EngineOverrideName,
    owners: list.map((e) => e.owner),
  }));
}

/** Test helper: drops all overrides and the error listener. */
export function resetEngineOverridesForTests(): void {
  chains.clear();
  errorListener = null;
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Closest candidate to a misspelled name, or null if nothing is reasonably close. */
export function suggestClosestName(name: string, candidates: readonly string[]): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  const lower = name.toLowerCase();
  for (const c of candidates) {
    const d = levenshtein(lower, c.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best && bestDist <= Math.max(4, Math.floor(name.length * 0.45)) ? best : null;
}

/** Minimal semver range check for `meta.engineApi` (supports `^x`, `~x.y`, `>=x.y.z`, `x.y.z`, `*`). */
export function satisfiesEngineApi(range: string | undefined, version: string = ENGINE_API_VERSION): boolean {
  if (!range) return false;
  const parse = (v: string): [number, number, number] | null => {
    const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(v.trim());
    return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
  };
  const cmp = (a: [number, number, number], b: [number, number, number]) =>
    a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const cur = parse(version);
  if (!cur) return false;
  return range
    .split('||')
    .map((r) => r.trim())
    .some((r) => {
      if (r === '*' || r === '') return r === '*';
      if (r.startsWith('^')) {
        const base = parse(r.slice(1));
        if (!base) return false;
        return cur[0] === base[0] && cmp(cur, base) >= 0;
      }
      if (r.startsWith('~')) {
        const base = parse(r.slice(1));
        if (!base) return false;
        return cur[0] === base[0] && cur[1] === base[1] && cmp(cur, base) >= 0;
      }
      if (r.startsWith('>=')) {
        const base = parse(r.slice(2));
        return Boolean(base) && cmp(cur, base!) >= 0;
      }
      const exact = parse(r);
      return Boolean(exact) && cmp(cur, exact!) === 0;
    });
}
