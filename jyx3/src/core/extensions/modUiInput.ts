import { toLuaArray } from './coreHookTypes';
import type {
  CustomPanelKeyBinding,
  ModHotkeyContext,
  ModHotkeySpec,
  ModSettingEntry,
  ModSettingValue,
} from './coreHookTypes';

/**
 * Pure helpers behind MOD hotkeys, custom panel key bindings / ticks and MOD settings entries.
 * No DOM or React: shared by the runtime, the UI and the tests.
 */

const KEY_ALIASES: Record<string, string> = {
  space: ' ',
  spacebar: ' ',
  esc: 'escape',
  return: 'enter',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  del: 'delete',
};

/** Lower-cases a `KeyboardEvent.key`-style name and resolves aliases (`'Space'` → `' '`). */
export function normalizeKeyName(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) return '';
  if (raw === ' ') return ' ';
  const k = raw.trim().toLowerCase();
  return KEY_ALIASES[k] ?? k;
}

/** Short display label for a normalized key (`' '` → `Space`, `'x'` → `X`, `'arrowup'` → `ArrowUp`). */
export function formatKeyName(key: string): string {
  const k = normalizeKeyName(key);
  if (!k) return '';
  if (k === ' ') return 'Space';
  if (k.length === 1) return k.toUpperCase();
  if (k.startsWith('arrow')) return `Arrow${k.slice(5, 6).toUpperCase()}${k.slice(6)}`;
  if (/^f\d{1,2}$/.test(k)) return k.toUpperCase();
  return k.charAt(0).toUpperCase() + k.slice(1);
}

/** `data-game-scope` values each hotkey context covers. */
export const MOD_HOTKEY_SCOPES: Record<Exclude<ModHotkeyContext, 'any'>, readonly string[]> = {
  world: ['world', 'world-actions'],
  battle: ['tactical'],
  rolePanel: ['team'],
  bag: ['bag'],
};

const ALL_CONTEXTS = Object.keys(MOD_HOTKEY_SCOPES) as Array<Exclude<ModHotkeyContext, 'any'>>;

export function hotkeyContexts(context: ModHotkeySpec['context']): Array<Exclude<ModHotkeyContext, 'any'>> {
  const list = Array.isArray(context) ? context : context ? [context] : ['world'];
  if (list.includes('any')) return [...ALL_CONTEXTS];
  return ALL_CONTEXTS.filter((c) => list.includes(c));
}

export function hotkeyMatchesScope(context: ModHotkeySpec['context'], scope: string | undefined): boolean {
  if (!scope) return false;
  return hotkeyContexts(context).some((c) => MOD_HOTKEY_SCOPES[c].includes(scope));
}

/** Validates a `sdk.ui.registerHotkey` argument; `null` when unusable. */
export function sanitizeHotkeySpec(raw: unknown): ModHotkeySpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim() : '';
  const key = normalizeKeyName(r.key);
  const actionApi = typeof r.actionApi === 'string' ? r.actionApi.trim() : '';
  if (!id || !key || !actionApi) return null;
  const rawCtx = Array.isArray(r.context) ? toLuaArray<unknown>(r.context) : r.context === undefined ? [] : [r.context];
  const valid: ModHotkeyContext[] = ['world', 'battle', 'rolePanel', 'bag', 'any'];
  const context = rawCtx.filter((c): c is ModHotkeyContext => valid.includes(c as ModHotkeyContext));
  return {
    id,
    key,
    actionApi,
    context: context.length === 0 ? 'world' : context.length === 1 ? context[0] : context,
    actionArgs: Array.isArray(r.actionArgs) ? toLuaArray<unknown>(r.actionArgs) : undefined,
    label: typeof r.label === 'string' && r.label.trim() ? r.label : undefined,
  };
}

/** Key a hotkey currently uses: the player's rebinding, else its default. */
export function effectiveHotkey(spec: ModHotkeySpec, overrides?: Record<string, string>): string {
  return normalizeKeyName(overrides?.[spec.id] ?? spec.key);
}

/**
 * Display name (`formatKeyName`) of the first hotkey that calls `actionApi` in `context` (player
 * rebinding applied), for key
 * hints on MOD buttons such as `ui.getMainHudExtra` quick buttons; `undefined` when none.
 */
export function hotkeyForAction(
  hotkeys: readonly ModHotkeySpec[],
  actionApi: string,
  context: Exclude<ModHotkeyContext, 'any'>,
  overrides?: Record<string, string>
): string | undefined {
  const spec = hotkeys.find((h) => h.actionApi === actionApi && hotkeyContexts(h.context).includes(context));
  const key = spec ? effectiveHotkey(spec, overrides) : '';
  return key ? formatKeyName(key) : undefined;
}

/** First hotkey bound to `key` in `scope`. */
export function findModHotkey(
  hotkeys: readonly ModHotkeySpec[],
  key: string,
  scope: string | undefined,
  overrides?: Record<string, string>
): ModHotkeySpec | undefined {
  const k = normalizeKeyName(key);
  if (!k) return undefined;
  return hotkeys.find((h) => effectiveHotkey(h, overrides) === k && hotkeyMatchesScope(h.context, scope));
}

export const MOD_HOTKEY_OVERRIDE_PREFIX = 'jyx3.modHotkeys.v1.';

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Player rebindings of one MOD's hotkeys (`hotkeyId → key`). */
export function readHotkeyOverrides(
  modId: string,
  storage: KeyValueStorage | null = defaultStorage()
): Record<string, string> {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(MOD_HOTKEY_OVERRIDE_PREFIX + modId) ?? 'null') as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [id, key] of Object.entries(parsed as Record<string, unknown>)) {
      const k = normalizeKeyName(key);
      if (k) out[id] = k;
    }
    return out;
  } catch {
    return {};
  }
}

/** Saves (or with `null`, resets) one rebinding; returns the new override map. */
export function writeHotkeyOverride(
  modId: string,
  hotkeyId: string,
  key: string | null,
  storage: KeyValueStorage | null = defaultStorage()
): Record<string, string> {
  const next = readHotkeyOverrides(modId, storage);
  const k = key === null ? '' : normalizeKeyName(key);
  if (k) next[hotkeyId] = k;
  else delete next[hotkeyId];
  try {
    if (Object.keys(next).length === 0) storage?.removeItem(MOD_HOTKEY_OVERRIDE_PREFIX + modId);
    else storage?.setItem(MOD_HOTKEY_OVERRIDE_PREFIX + modId, JSON.stringify(next));
  } catch {
    // private mode: session-only
  }
  return next;
}

/** Panel key bindings matching a key event. `down` bindings ignore auto-repeat. */
export function matchPanelKeyBindings(
  bindings: unknown,
  key: string,
  phase: 'down' | 'up',
  repeat = false
): CustomPanelKeyBinding[] {
  const k = normalizeKeyName(key);
  if (!k || (phase === 'down' && repeat)) return [];
  return toLuaArray<CustomPanelKeyBinding>(bindings).filter(
    (b) =>
      b &&
      typeof b.actionApi === 'string' &&
      b.actionApi &&
      normalizeKeyName(b.key) === k &&
      (b.on ?? 'down') === phase
  );
}

/** Tick interval of a realtime panel, or `null` when the panel does not tick. */
export function resolvePanelTickMs(tickMs: unknown, onTickApi: unknown): number | null {
  if (typeof onTickApi !== 'string' || !onTickApi) return null;
  const ms = Number(tickMs);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.max(50, Math.round(ms));
}

/** Whether Esc should close the panel. */
export function panelClosesOnEsc(spec: { closable?: boolean; closeOnEsc?: boolean }): boolean {
  return spec.closeOnEsc ?? spec.closable !== false;
}

/** `{ row, col }` of a row-major grid cell index. */
export function gridCellPosition(index: number, cols: number): { row: number; col: number } {
  const c = Math.max(1, Math.trunc(cols) || 1);
  return { row: Math.floor(index / c), col: index % c };
}

/** MOD storage key a settings entry is saved under (`sdk.storage.get('settings.<id>')`). */
export function modSettingStorageKey(id: string): string {
  return `settings.${id}`;
}

function isSettingValue(v: unknown): v is ModSettingValue {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

/** Drops malformed `ui.getSettingsExtra` entries. */
export function normalizeModSettingEntries(raw: unknown): ModSettingEntry[] {
  const out: ModSettingEntry[] = [];
  const seen = new Set<string>();
  for (const item of toLuaArray<Record<string, unknown>>(raw)) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label : '';
    const type =
      item.type === 'select'
        ? 'select'
        : item.type === 'toggle'
          ? 'toggle'
          : item.type === 'action'
            ? 'action'
            : null;
    if (!id || !label || !type || seen.has(id)) continue;
    const options = toLuaArray<Record<string, unknown>>(item.options)
      .filter((o) => o && isSettingValue(o.value) && typeof o.label === 'string')
      .map((o) => ({ value: o.value as ModSettingValue, label: String(o.label) }));
    if (type === 'select' && options.length === 0) continue;
    const actionApi = typeof item.actionApi === 'string' ? item.actionApi.trim() : '';
    if (type === 'action' && !actionApi) continue;
    seen.add(id);
    out.push({
      id,
      label,
      type,
      options: type === 'select' ? options : undefined,
      default: isSettingValue(item.default) ? item.default : undefined,
      hint: typeof item.hint === 'string' ? item.hint : undefined,
      actionApi: type === 'action' ? actionApi : undefined,
      actionArgs: type === 'action' && Array.isArray(item.actionArgs) ? toLuaArray<unknown>(item.actionArgs) : undefined,
      actionLabel: type === 'action' && typeof item.actionLabel === 'string' ? item.actionLabel : undefined,
      disabled: item.disabled === true ? true : undefined,
      badge: typeof item.badge === 'string' && item.badge.trim() ? item.badge.trim() : undefined,
    });
  }
  return out;
}

/** Current value of a settings entry: the stored value, else its default (toggle: `false`, select: first option). */
export function resolveModSettingValue(entry: ModSettingEntry, stored: unknown): ModSettingValue {
  if (entry.type === 'toggle') {
    if (typeof stored === 'boolean') return stored;
    return typeof entry.default === 'boolean' ? entry.default : false;
  }
  const options = entry.options ?? [];
  if (isSettingValue(stored) && options.some((o) => o.value === stored)) return stored;
  if (entry.default !== undefined && options.some((o) => o.value === entry.default)) return entry.default;
  return options[0]?.value ?? '';
}
