import type { LuaEngine } from 'wasmoon';
import type { BattleState, BattleUnit } from '../battle/battleEngine';
import { createRoleInstance } from '../rpg/roleLogic';
import {
  getSharedLuaFactory,
  installJyx2LuaBridge,
  type Jyx2LuaBridgeHost,
} from '../events/luaEventRunner';
import type { ModPackage } from '../schema/modSchema';
import {
  isKnownCoreHook,
  resolveBootCoreScriptKeys,
  suggestClosestHookName,
} from './coreHookRegistry';
import {
  toLuaArray,
  type CoreHookInvoker,
  type CustomConsoleCommandMeta,
  type CustomLuaApiMeta,
  type ModExtensionDiagnostic,
  type ModExtensionHostAdapter,
  type ModExtensionLogEntry,
  type RegisteredHookSummary,
} from './coreHookTypes';

export { toLuaArray };

/**
 * Recursively replaces `null` with `undefined` before passing JS values into `wasmoon`.
 * `wasmoon` 1.16's `PromiseTypeExtension.pushValue` accesses `.then` on `typeof val === 'object'`
 * values without guarding `val !== null`, so JS `null` would throw when pushed to Lua.
 */
function sanitizeForLua(val: unknown, seen?: WeakMap<object, unknown>): unknown {
  if (val === null || val === undefined) return undefined;
  if (typeof val !== 'object') return val;
  if (val instanceof Date) return val.toISOString();
  const map = seen ?? new WeakMap<object, unknown>();
  if (map.has(val)) return map.get(val);
  if (Array.isArray(val)) {
    const out: unknown[] = [];
    map.set(val, out);
    for (let i = 0; i < val.length; i++) {
      out[i] = sanitizeForLua(val[i], map);
    }
    return out;
  }
  const out: Record<string, unknown> = {};
  map.set(val, out);
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    out[k] = sanitizeForLua(v, map);
  }
  return out;
}

/**
 * Resolves a virtual `require(modName)` argument against `mod.luaScripts`.
 */
export function resolveVirtualModuleKey(
  rawName: string,
  scripts: Record<string, string> | undefined
): string | null {
  if (!scripts) return null;
  const cleaned = rawName
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.lua$/i, '');
  if (!cleaned) return null;
  const slashForm = cleaned.replace(/\./g, '/');
  const candidates = Array.from(
    new Set([
      cleaned,
      slashForm,
      `lib/${cleaned}`,
      `lib/${slashForm}`,
      `core/${cleaned}`,
      `core/${slashForm}`,
      `core/lib/${cleaned}`,
      `core/lib/${slashForm}`,
    ])
  );
  for (const cand of candidates) {
    if (Object.prototype.hasOwnProperty.call(scripts, cand)) {
      return cand;
    }
  }
  return null;
}

/**
 * Parses a Lua 5.4 compiler or runtime error message into structured line & script location.
 */
export function parseLuaErrorLocation(
  rawError: string,
  fallbackScriptKey: string
): { scriptKey: string; line: number; message: string } {
  const text = String(rawError || '未知 Lua 错误').trim();
  // Match `[string "@core/rules.lua"]:14: message` or `@core/rules.lua:14: message` or `[string "..."]:14: message`
  const bracketMatch = /\[string\s+"@?([^"]+)"\]:(\d+):\s*(.+)/s.exec(text);
  if (bracketMatch) {
    const key = bracketMatch[1].replace(/\.lua$/i, '') || fallbackScriptKey;
    return {
      scriptKey: key,
      line: Math.max(1, Number(bracketMatch[2]) || 1),
      message: bracketMatch[3].trim(),
    };
  }
  const atMatch = /@([^:\s]+):(\d+):\s*(.+)/s.exec(text);
  if (atMatch) {
    const key = atMatch[1].replace(/\.lua$/i, '') || fallbackScriptKey;
    return {
      scriptKey: key,
      line: Math.max(1, Number(atMatch[2]) || 1),
      message: atMatch[3].trim(),
    };
  }
  const genericLine = /:(\d+):\s*(.+)/s.exec(text);
  if (genericLine) {
    return {
      scriptKey: fallbackScriptKey,
      line: Math.max(1, Number(genericLine[1]) || 1),
      message: genericLine[2].trim(),
    };
  }
  return { scriptKey: fallbackScriptKey, line: 1, message: text };
}

function makeFallbackAdapter(mod: ModPackage): ModExtensionHostAdapter {
  const memStorage = new Map<string, unknown>();
  const memFlags = new Map<string, string>();
  const memModData = new Map<string, unknown>();
  const memLogs: string[] = [];
  let openPanelId: string | null = null;
  return {
    getMod: () => mod,
    getSceneId: () => mod.startSceneId,
    getSilver: () => mod.startingSilver,
    getParty: () => [],
    getInventory: () => [],
    getFlag: (k) => memFlags.get(k) ?? '',
    setFlag: (k, v) => {
      memFlags.set(k, v);
    },
    getFlagInt: (k) => Number(memFlags.get(k) ?? 0) || 0,
    setFlagInt: (k, v) => {
      memFlags.set(k, String(Math.trunc(v)));
    },
    getModData: (k) => memModData.get(k),
    setModData: (k, v) => {
      memModData.set(k, v);
    },
    appendLog: (t) => {
      memLogs.push(t);
    },
    getLogs: () => memLogs,
    storageGet: (k) => memStorage.get(k),
    storageSet: (k, v) => {
      memStorage.set(k, v);
    },
    storageRemove: (k) => {
      memStorage.delete(k);
    },
    storageKeys: () => Array.from(memStorage.keys()),
    storageClear: () => {
      memStorage.clear();
    },
    openCustomPanel: (panelId) => {
      openPanelId = panelId;
    },
    closeCustomPanel: (panelId) => {
      if (!panelId || openPanelId === panelId) openPanelId = null;
    },
    refreshCustomPanel: () => {},
    getOpenCustomPanelId: () => openPanelId,
  };
}

export interface ModExtensionRuntimeOptions {
  /** Override boot script list (defaults to `resolveBootCoreScriptKeys(mod)`). */
  bootScriptKeys?: string[];
  /** Lua memory ceiling in bytes (default 64 MiB). */
  memoryMaxBytes?: number;
  /** Per-call execution timeout in ms (default 3000 ms). */
  functionTimeoutMs?: number;
}

/**
 * Persistent, sandboxed Lua 5.4 runtime for a single active MOD.
 *
 * Capabilities:
 * - Boots MOD core extension scripts (`core/*.lua` & `mod.coreScripts`) with sandboxed `require()`.
 * - Runs synchronous Core Hooks (`rpg.*`, `battle.*`, `game.*`, `console.*`, `ui.*`) with
 *   chain-of-responsibility `next(ctx)` and automatic error isolation / fallback.
 * - Registers MOD-defined custom Lua APIs (`jyx3.api.register(...)`) that are callable from
 *   both core scripts and story/event Lua scripts — including coroutine-yielding async APIs!
 * - Executes story/event Lua scripts (`runEventScript`) on isolated coroutine threads in the
 *   same VM so `bridge.*` hooks, custom APIs, `require()`, and `jyx3.shared` work seamlessly.
 */
export class ModExtensionRuntime implements CoreHookInvoker {
  private readonly lua: LuaEngine;
  private readonly mod: ModPackage;
  private adapter: ModExtensionHostAdapter;
  private activeBridgeHost: Jyx2LuaBridgeHost | null = null;
  private disposed = false;
  private loadingScriptKey: string | undefined;

  private readonly activeHookNames = new Set<string>();
  private readonly registeredHooks: RegisteredHookSummary[] = [];
  private readonly registeredApis = new Map<string, CustomLuaApiMeta>();
  private readonly registeredConsoleCmds = new Map<string, CustomConsoleCommandMeta>();
  private readonly loadErrors: ModExtensionDiagnostic[] = [];
  private readonly logs: ModExtensionLogEntry[] = [];
  private readonly bootScriptKeys: string[];
  private readonly battleStateStack: BattleState[] = [];

  private dispatchHookSyncFn:
    | ((hookName: string, ctx: unknown, defaultFn: (c: unknown) => unknown) => unknown)
    | null = null;
  private emitHookSyncFn: ((hookName: string, ctx: unknown) => void) | null = null;

  private constructor(
    lua: LuaEngine,
    mod: ModPackage,
    adapter: ModExtensionHostAdapter,
    bootScriptKeys: string[]
  ) {
    this.lua = lua;
    this.mod = mod;
    this.adapter = adapter;
    this.bootScriptKeys = bootScriptKeys;
  }

  static async create(
    mod: ModPackage,
    hostAdapter?: ModExtensionHostAdapter,
    options?: ModExtensionRuntimeOptions
  ): Promise<ModExtensionRuntime> {
    const adapter = hostAdapter ?? makeFallbackAdapter(mod);
    const bootScriptKeys =
      options?.bootScriptKeys ?? resolveBootCoreScriptKeys(mod.luaScripts, mod.coreScripts);

    const factory = getSharedLuaFactory();
    const lua = await factory.createEngine({
      openStandardLibs: true,
      enableProxy: false,
      traceAllocations: true,
      functionTimeout: options?.functionTimeoutMs ?? 3000,
    });
    lua.global.setMemoryMax(options?.memoryMaxBytes ?? 64 * 1024 * 1024);

    const rt = new ModExtensionRuntime(lua, mod, adapter, bootScriptKeys);
    await rt.initialize();
    return rt;
  }

  setHostAdapter(adapter: ModExtensionHostAdapter): void {
    this.adapter = adapter;
  }

  private pushLog(level: 'info' | 'warn' | 'error', message: string, scriptKey?: string): void {
    this.logs.push({
      level,
      message,
      timestamp: Date.now(),
      scriptKey: scriptKey ?? this.loadingScriptKey,
    });
    if (this.logs.length > 250) {
      this.logs.splice(0, this.logs.length - 250);
    }
  }

  private async initialize(): Promise<void> {
    const lua = this.lua;
    const modScripts = this.mod.luaScripts ?? {};

    // Build fast O(1) lookup maps for `jyx3.data.*`
    const dataTables: Record<string, Map<string, unknown>> = {
      characters: new Map(this.mod.characters.map((c) => [c.id, c])),
      skills: new Map(this.mod.skills.map((s) => [s.id, s])),
      items: new Map(this.mod.items.map((i) => [i.id, i])),
      scenes: new Map(this.mod.scenes.map((s) => [s.id, s])),
      battles: new Map(this.mod.battles.map((b) => [b.id, b])),
      shops: new Map(this.mod.shops.map((s) => [s.id, s])),
    };

    // Host callbacks bound for the Lua SDK
    lua.global.set('__jyx3_resolve_module', (modName: string) => {
      const key = resolveVirtualModuleKey(String(modName ?? ''), modScripts);
      if (!key) return undefined;
      const src = (modScripts[key] ?? '').replace(/^\uFEFF/, '');
      return { key, source: src };
    });

    lua.global.set(
      '__jyx3_notify_hook_registered',
      (hookName: string, id: string, priority: number) => {
        const name = String(hookName ?? '');
        this.activeHookNames.add(name);
        const existingIdx = this.registeredHooks.findIndex(
          (h) => h.hookName === name && h.id === id
        );
        const entry: RegisteredHookSummary = {
          hookName: name,
          id: String(id),
          priority: Number(priority) || 0,
          scriptKey: this.loadingScriptKey,
        };
        if (existingIdx >= 0) this.registeredHooks[existingIdx] = entry;
        else this.registeredHooks.push(entry);

        if (!isKnownCoreHook(name)) {
          const hint = suggestClosestHookName(name);
          const msg = hint
            ? `未知的核心 Hook "${name}"，是否想写 "${hint}"？`
            : `未知的核心 Hook "${name}"（不会由引擎触发，除非被自定义代码手动触发）`;
          this.pushLog('warn', msg);
          if (this.loadingScriptKey) {
            this.loadErrors.push({
              scriptKey: this.loadingScriptKey,
              line: 1,
              column: 1,
              severity: 'warning',
              code: 'JYX3_UNKNOWN_HOOK',
              message: msg,
              source: 'jyx3-hook',
            });
          }
        }
      }
    );

    lua.global.set('__jyx3_notify_hook_removed', (hookName: string, id: string, remaining: number) => {
      const name = String(hookName ?? '');
      const idx = this.registeredHooks.findIndex((h) => h.hookName === name && h.id === String(id));
      if (idx >= 0) this.registeredHooks.splice(idx, 1);
      if (Number(remaining) <= 0) {
        this.activeHookNames.delete(name);
      }
    });

    lua.global.set(
      '__jyx3_notify_api_registered',
      (name: string, meta?: Record<string, unknown>) => {
        const apiName = String(name ?? '').trim();
        if (!apiName) return;
        const params = meta?.params ? toLuaArray<string>(meta.params).map(String) : undefined;
        this.registeredApis.set(apiName, {
          name: apiName,
          signature: typeof meta?.signature === 'string' ? meta.signature : `${apiName}(...)`,
          params,
          detail: typeof meta?.detail === 'string' ? meta.detail : 'MOD 自定义 Lua API',
          doc: typeof meta?.doc === 'string' ? meta.doc : undefined,
          snippet: typeof meta?.snippet === 'string' ? meta.snippet : undefined,
          async: Boolean(meta?.async),
          scriptKey: this.loadingScriptKey,
        });
      }
    );

    lua.global.set('__jyx3_notify_api_removed', (name: string) => {
      this.registeredApis.delete(String(name ?? ''));
    });

    lua.global.set(
      '__jyx3_notify_console_registered',
      (cmdName: string, meta?: Record<string, unknown>) => {
        const key = String(cmdName ?? '').trim().toLowerCase();
        if (!key) return;
        this.registeredConsoleCmds.set(key, {
          name: String(cmdName ?? '').trim(),
          usage: typeof meta?.usage === 'string' ? meta.usage : undefined,
          description: typeof meta?.description === 'string' ? meta.description : undefined,
          scriptKey: this.loadingScriptKey,
        });
      }
    );

    lua.global.set('__jyx3_notify_console_removed', (cmdName: string) => {
      this.registeredConsoleCmds.delete(String(cmdName ?? '').trim().toLowerCase());
    });

    lua.global.set('__jyx3_on_hook_error', (hookName: string, errMsg: string) => {
      this.pushLog('error', `[Hook:${hookName}] ${errMsg}`);
    });

    lua.global.set('__jyx3_log', (level: string, msg: string) => {
      const lv = level === 'warn' || level === 'error' ? level : 'info';
      this.pushLog(lv, String(msg ?? ''));
    });

    // Data accessors (lazy O(1) lookup by string or numeric ID)
    lua.global.set('__jyx3_data_get', (kind: string, id: string | number) => {
      const map = dataTables[String(kind)];
      if (!map) return undefined;
      return sanitizeForLua(map.get(String(id)));
    });
    lua.global.set('__jyx3_data_list', (kind: string) => {
      const map = dataTables[String(kind)];
      return map ? sanitizeForLua(Array.from(map.values())) : [];
    });
    lua.global.set('__jyx3_data_meta', () => sanitizeForLua(this.mod.meta));

    // Live runtime state bindings
    lua.global.set('__jyx3_state_scene_id', () => this.adapter.getSceneId?.() ?? '');
    lua.global.set('__jyx3_state_silver', () => this.adapter.getSilver?.() ?? 0);
    lua.global.set('__jyx3_state_set_silver', (n: number) =>
      this.adapter.setSilver?.(Math.max(0, Math.trunc(Number(n) || 0)))
    );
    lua.global.set('__jyx3_state_party', () => sanitizeForLua(this.adapter.getParty?.() ?? []));
    lua.global.set('__jyx3_state_role', (rid: string | number) =>
      sanitizeForLua(this.adapter.getRole?.(String(rid)))
    );
    lua.global.set('__jyx3_state_update_role', (rid: string | number, patch: Record<string, unknown>) =>
      this.adapter.updateRole?.(String(rid), patch ?? {}) ?? false
    );
    lua.global.set('__jyx3_state_inventory', () => this.adapter.getInventory?.() ?? []);
    lua.global.set('__jyx3_state_item_count', (iid: string | number) =>
      this.adapter.getItemCount?.(String(iid)) ?? 0
    );
    lua.global.set('__jyx3_state_add_item', (iid: string | number, cnt: number, showHint?: boolean) =>
      this.adapter.addItem?.(String(iid), Math.trunc(Number(cnt) || 0), showHint !== false)
    );
    lua.global.set('__jyx3_state_get_flag', (k: string) => this.adapter.getFlag?.(String(k)) ?? '');
    lua.global.set('__jyx3_state_set_flag', (k: string, v: string) =>
      this.adapter.setFlag?.(String(k), String(v ?? ''))
    );
    lua.global.set('__jyx3_state_get_flag_int', (k: string) => {
      if (this.adapter.getFlagInt) return this.adapter.getFlagInt(String(k));
      const raw = this.adapter.getFlag?.(String(k));
      const parsed = raw !== undefined ? Number.parseInt(raw, 10) : NaN;
      return Number.isFinite(parsed) ? parsed : 0;
    });
    lua.global.set('__jyx3_state_set_flag_int', (k: string, v: number) => {
      const iv = Math.trunc(Number(v) || 0);
      if (this.adapter.setFlagInt) {
        this.adapter.setFlagInt(String(k), iv);
      } else {
        this.adapter.setFlag?.(String(k), String(iv));
      }
    });
    lua.global.set('__jyx3_state_get_mod_data', (k: string) =>
      sanitizeForLua(this.adapter.getModData?.(String(k)))
    );
    lua.global.set('__jyx3_state_set_mod_data', (k: string, v: unknown) =>
      this.adapter.setModData?.(String(k), v)
    );
    lua.global.set('__jyx3_state_append_log', (t: string) =>
      this.adapter.appendLog?.(String(t ?? ''))
    );
    lua.global.set('__jyx3_state_get_logs', () => this.adapter.getLogs?.() ?? []);
    lua.global.set('__jyx3_state_toast', (msg: string, tone?: string) => {
      const safeTone = tone === 'success' || tone === 'warn' ? tone : 'info';
      this.adapter.toast?.(String(msg ?? ''), safeTone);
    });
    lua.global.set('__jyx3_state_auto_save', () => this.adapter.autoSave?.());
    lua.global.set('__jyx3_state_teleport', (sid: string | number) =>
      this.adapter.teleport?.(String(sid))
    );

    // Live battle runtime helpers (prefer active in-flight BattleState during battle hooks, fallback to host adapter)
    const getLiveBattle = (): BattleState | undefined =>
      this.battleStateStack.length > 0
        ? this.battleStateStack[this.battleStateStack.length - 1]
        : undefined;

    const findLiveUnit = (uid: string): BattleUnit | undefined =>
      getLiveBattle()?.units.find((u) => u.unitId === uid);

    const spawnIntoBattleState = (
      st: BattleState,
      opts: {
        characterId: string;
        team: 'player' | 'enemy';
        col?: number;
        row?: number;
        hpRatio?: number;
        attrScale?: number;
        unitId?: string;
        name?: string;
      }
    ): BattleUnit | null => {
      const charDef = this.mod.characters.find((c) => c.id === opts.characterId);
      if (!charDef) return null;
      const role = createRoleInstance(charDef);
      if (opts.name) role.name = opts.name;
      if (typeof opts.attrScale === 'number' && Number.isFinite(opts.attrScale) && opts.attrScale > 0) {
        const s = opts.attrScale;
        role.maxHp = Math.max(1, Math.round(role.maxHp * s));
        role.hp = role.maxHp;
        role.maxMp = Math.max(0, Math.round(role.maxMp * s));
        role.mp = role.maxMp;
        role.attack = Math.max(1, Math.round(role.attack * s));
        role.defence = Math.max(0, Math.round(role.defence * s));
        role.qinggong = Math.max(1, Math.round(role.qinggong * s));
      }
      if (typeof opts.hpRatio === 'number' && Number.isFinite(opts.hpRatio) && opts.hpRatio > 0) {
        role.hp = Math.max(1, Math.min(role.maxHp, Math.round(role.maxHp * opts.hpRatio)));
      }
      // Pick requested cell or nearest unblocked unoccupied cell
      let col = typeof opts.col === 'number' ? Math.round(opts.col) : Math.floor(st.grid.cols / 2);
      let row = typeof opts.row === 'number' ? Math.round(opts.row) : Math.floor(st.grid.rows / 2);
      const isFree = (c: number, r: number): boolean => {
        if (c < 0 || r < 0 || c >= st.grid.cols || r >= st.grid.rows) return false;
        const cellType = st.grid.cells[`${c},${r}`];
        if (cellType === 'blocked') return false;
        return !st.units.some((u) => u.alive && u.col === c && u.row === r);
      };
      if (!isFree(col, row)) {
        let found = false;
        for (let rad = 1; rad <= Math.max(st.grid.cols, st.grid.rows) && !found; rad++) {
          for (let dr = -rad; dr <= rad && !found; dr++) {
            for (let dc = -rad; dc <= rad && !found; dc++) {
              if (Math.abs(dc) + Math.abs(dr) !== rad) continue;
              if (isFree(col + dc, row + dr)) {
                col += dc;
                row += dr;
                found = true;
              }
            }
          }
        }
      }
      const uid =
        opts.unitId && !st.units.some((u) => u.unitId === opts.unitId)
          ? opts.unitId
          : `${opts.team}_spawn_${opts.characterId}_${st.units.length + 1}`;
      const unit: BattleUnit = {
        unitId: uid,
        team: opts.team,
        role,
        col,
        row,
        facingRotY: opts.team === 'player' ? 0 : Math.PI,
        hasMoved: false,
        hasActed: false,
        isWaiting: false,
        alive: true,
        buffs: {},
        tags: {},
      };
      st.units.push(unit);
      if (!st.turnOrder.includes(uid)) {
        st.turnOrder.push(uid);
      }
      return unit;
    };

    lua.global.set('__jyx3_battle_active', () => {
      const live = getLiveBattle();
      return live ? live.status === 'ongoing' : (this.adapter.isInBattle?.() ?? false);
    });
    lua.global.set('__jyx3_battle_units', () => {
      const live = getLiveBattle();
      return sanitizeForLua(live ? live.units : (this.adapter.getBattleUnits?.() ?? []));
    });
    lua.global.set('__jyx3_battle_unit', (uid: string) => {
      const id = String(uid);
      const live = getLiveBattle();
      if (live) return sanitizeForLua(live.units.find((u) => u.unitId === id));
      return sanitizeForLua(this.adapter.getBattleUnit?.(id));
    });
    lua.global.set('__jyx3_battle_unit_by_role', (rid: string | number) => {
      const id = String(rid);
      const live = getLiveBattle();
      if (live) return sanitizeForLua(live.units.find((u) => u.role.characterId === id));
      return sanitizeForLua(this.adapter.getBattleUnitByRole?.(id));
    });
    lua.global.set('__jyx3_battle_get_buff', (uid: string, bid: string) => {
      const liveUnit = findLiveUnit(String(uid));
      if (liveUnit) return liveUnit.buffs?.[String(bid)] ?? 0;
      return this.adapter.getUnitBuff?.(String(uid), String(bid)) ?? 0;
    });
    lua.global.set('__jyx3_battle_set_buff', (uid: string, bid: string, stacks: number) => {
      const liveUnit = findLiveUnit(String(uid));
      const val = Number(stacks) || 0;
      if (liveUnit) {
        if (!liveUnit.buffs) liveUnit.buffs = {};
        if (val <= 0) {
          delete liveUnit.buffs[String(bid)];
          return 0;
        }
        liveUnit.buffs[String(bid)] = val;
        return val;
      }
      return this.adapter.setUnitBuff?.(String(uid), String(bid), val) ?? 0;
    });
    lua.global.set('__jyx3_battle_add_buff', (uid: string, bid: string, delta: number) => {
      const liveUnit = findLiveUnit(String(uid));
      const d = Number(delta) || 0;
      if (liveUnit) {
        if (!liveUnit.buffs) liveUnit.buffs = {};
        const next = (liveUnit.buffs[String(bid)] ?? 0) + d;
        if (next <= 0) {
          delete liveUnit.buffs[String(bid)];
          return 0;
        }
        liveUnit.buffs[String(bid)] = next;
        return next;
      }
      return this.adapter.addUnitBuff?.(String(uid), String(bid), d) ?? 0;
    });
    lua.global.set('__jyx3_battle_remove_buff', (uid: string, bid: string) => {
      const liveUnit = findLiveUnit(String(uid));
      if (liveUnit) {
        if (liveUnit.buffs) delete liveUnit.buffs[String(bid)];
        return;
      }
      this.adapter.removeUnitBuff?.(String(uid), String(bid));
    });
    lua.global.set('__jyx3_battle_clear_buffs', (uid: string, prefix?: string) => {
      const liveUnit = findLiveUnit(String(uid));
      const pfx = prefix ? String(prefix) : undefined;
      if (liveUnit) {
        if (!liveUnit.buffs) return;
        if (!pfx) {
          liveUnit.buffs = {};
        } else {
          for (const k of Object.keys(liveUnit.buffs)) {
            if (k.startsWith(pfx)) delete liveUnit.buffs[k];
          }
        }
        return;
      }
      this.adapter.clearUnitBuffs?.(String(uid), pfx);
    });
    lua.global.set('__jyx3_battle_get_buffs', (uid: string) => {
      const liveUnit = findLiveUnit(String(uid));
      if (liveUnit) return { ...(liveUnit.buffs ?? {}) };
      return this.adapter.getUnitBuffs?.(String(uid)) ?? {};
    });
    lua.global.set('__jyx3_battle_get_tag', (uid: string, key: string) => {
      const liveUnit = findLiveUnit(String(uid));
      if (liveUnit) return sanitizeForLua(liveUnit.tags?.[String(key)]);
      return sanitizeForLua(this.adapter.getUnitTag?.(String(uid), String(key)));
    });
    lua.global.set('__jyx3_battle_set_tag', (uid: string, key: string, val: unknown) => {
      const liveUnit = findLiveUnit(String(uid));
      if (liveUnit) {
        if (!liveUnit.tags) liveUnit.tags = {};
        if (val === null || val === undefined) {
          delete liveUnit.tags[String(key)];
        } else {
          liveUnit.tags[String(key)] = val;
        }
        return;
      }
      this.adapter.setUnitTag?.(String(uid), String(key), val);
    });
    lua.global.set('__jyx3_battle_queue_extra_turn', (uid: string) => {
      const id = String(uid);
      const live = getLiveBattle();
      if (live) {
        if (!live.units.some((u) => u.unitId === id && u.alive)) return false;
        if (!live.extraTurnQueue) live.extraTurnQueue = [];
        live.extraTurnQueue.push(id);
        return true;
      }
      return this.adapter.queueExtraTurn?.(id) ?? false;
    });
    lua.global.set('__jyx3_battle_spawn_unit', (opts: Record<string, unknown>) => {
      const parsed = {
        characterId: String(opts?.characterId ?? ''),
        team: (opts?.team === 'enemy' ? 'enemy' : 'player') as 'player' | 'enemy',
        col: typeof opts?.col === 'number' ? opts.col : undefined,
        row: typeof opts?.row === 'number' ? opts.row : undefined,
        hpRatio: typeof opts?.hpRatio === 'number' ? opts.hpRatio : undefined,
        attrScale: typeof opts?.attrScale === 'number' ? opts.attrScale : undefined,
        unitId: typeof opts?.unitId === 'string' ? opts.unitId : undefined,
        name: typeof opts?.name === 'string' ? opts.name : undefined,
      };
      const live = getLiveBattle();
      if (live) return sanitizeForLua(spawnIntoBattleState(live, parsed));
      return sanitizeForLua(this.adapter.spawnBattleUnit?.(parsed));
    });
    lua.global.set(
      '__jyx3_battle_add_popup',
      (col: number, row: number, text: string, tone?: string) => {
        const validTone =
          tone === 'damage' ||
          tone === 'heal' ||
          tone === 'poison' ||
          tone === 'info' ||
          tone === 'hurt' ||
          tone === 'mp' ||
          tone === 'item'
            ? tone
            : 'info';
        const live = getLiveBattle();
        if (live) {
          live.lastPopups.push({
            id: `mod_pop_${Date.now()}_${live.lastPopups.length}`,
            col: Number(col) || 0,
            row: Number(row) || 0,
            text: String(text ?? ''),
            tone: validTone,
          });
          return;
        }
        this.adapter.addBattlePopup?.(Number(col) || 0, Number(row) || 0, String(text ?? ''), validTone);
      }
    );
    lua.global.set('__jyx3_battle_add_log', (text: string) => {
      const live = getLiveBattle();
      if (live) {
        live.logs.push(String(text ?? ''));
        return;
      }
      this.adapter.addBattleLog?.(String(text ?? ''));
    });

    // Cross-save persistent MOD storage
    lua.global.set('__jyx3_storage_get', (k: string) =>
      sanitizeForLua(this.adapter.storageGet?.(String(k)))
    );
    lua.global.set('__jyx3_storage_set', (k: string, v: unknown) =>
      this.adapter.storageSet?.(String(k), v)
    );
    lua.global.set('__jyx3_storage_remove', (k: string) =>
      this.adapter.storageRemove?.(String(k))
    );
    lua.global.set('__jyx3_storage_keys', () => this.adapter.storageKeys?.() ?? []);
    lua.global.set('__jyx3_storage_clear', () => this.adapter.storageClear?.());

    // Declarative custom MOD UI panel helpers (`jyx3.ui.*`)
    lua.global.set('__jyx3_ui_open_panel', (panelId: string, params?: Record<string, unknown>) => {
      const id = String(panelId ?? '').trim();
      if (!id) return;
      this.adapter.openCustomPanel?.(
        id,
        params && typeof params === 'object' ? params : undefined
      );
    });
    lua.global.set('__jyx3_ui_close_panel', (panelId?: string) => {
      this.adapter.closeCustomPanel?.(panelId ? String(panelId) : undefined);
    });
    lua.global.set('__jyx3_ui_refresh_panel', () => {
      this.adapter.refreshCustomPanel?.();
    });
    lua.global.set('__jyx3_ui_open_panel_id', () =>
      sanitizeForLua(this.adapter.getOpenCustomPanelId?.())
    );

    // 1. Sandbox the Lua environment & install the `jyx3` SDK + virtual `require()`
    await lua.doString(`
      -- Strict sandbox: remove host OS/filesystem/debug escape hatches
      io = nil
      debug = nil
      dofile = nil
      loadfile = nil
      if os then
        os = {
          clock = os.clock,
          time = os.time,
          date = os.date,
          difftime = os.difftime,
        }
      end
      if package then
        package.loadlib = nil
        package.path = ""
        package.cpath = ""
      end

      -- Redirect print() into JYX3 MOD runtime log buffer
      print = function(...)
        local parts = {}
        local n = select("#", ...)
        for i = 1, n do
          parts[i] = tostring(select(i, ...))
        end
        __jyx3_log("info", table.concat(parts, "\\t"))
      end

      -- Core Hook Registry (priority DESC, insertion order ASC)
      __jyx3_hooks = {}
      __jyx3_hook_seq = 0
      __jyx3_custom_apis = {}
      __jyx3_console_cmds = {}
      __jyx3_shared = {}

      local function sortHookChain(chain)
        table.sort(chain, function(a, b)
          if a.priority ~= b.priority then
            return a.priority > b.priority
          end
          return a.order < b.order
        end)
      end

      function __jyx3_dispatch_hook(hookName, ctx, defaultFn)
        local chain = __jyx3_hooks[hookName]
        if not chain or #chain == 0 then
          return defaultFn(ctx)
        end
        local function callAt(idx, curCtx)
          local entry = chain[idx]
          if not entry then
            return defaultFn(curCtx)
          end
          return entry.fn(curCtx, function(nextCtx)
            if nextCtx == nil then
              return callAt(idx + 1, curCtx)
            end
            return callAt(idx + 1, nextCtx)
          end)
        end
        local ok, res = pcall(callAt, 1, ctx)
        if not ok then
          __jyx3_on_hook_error(hookName, tostring(res))
          return defaultFn(ctx)
        end
        return res
      end

      -- Coroutine-safe dispatcher for async bridge hooks (no pcall wrapping yield boundary needed if ok)
      function __jyx3_dispatch_hook_async(hookName, ctx, defaultFn)
        local chain = __jyx3_hooks[hookName]
        if not chain or #chain == 0 then
          return defaultFn(ctx)
        end
        local function callAt(idx, curCtx)
          local entry = chain[idx]
          if not entry then
            return defaultFn(curCtx)
          end
          return entry.fn(curCtx, function(nextCtx)
            if nextCtx == nil then
              return callAt(idx + 1, curCtx)
            end
            return callAt(idx + 1, nextCtx)
          end)
        end
        return callAt(1, ctx)
      end

      function __jyx3_emit_hook(hookName, ctx)
        local chain = __jyx3_hooks[hookName]
        if not chain or #chain == 0 then return end
        for i = 1, #chain do
          local ok, err = pcall(chain[i].fn, ctx, function() end)
          if not ok then
            __jyx3_on_hook_error(hookName, tostring(err))
          end
        end
      end

      local function makeLazyDataProxy(kind)
        local cache = {}
        return setmetatable({}, {
          __index = function(_, id)
            local sid = tostring(id)
            local cached = cache[sid]
            if cached ~= nil then
              return cached == false and nil or cached
            end
            local val = __jyx3_data_get(kind, sid)
            cache[sid] = val == nil and false or val
            return val
          end
        })
      end

      jyx3 = {
        version = "1.0.0",
        shared = __jyx3_shared,

        log = function(...)
          local parts = {}
          local n = select("#", ...)
          for i = 1, n do parts[i] = tostring(select(i, ...)) end
          __jyx3_log("info", table.concat(parts, " "))
        end,

        warn = function(...)
          local parts = {}
          local n = select("#", ...)
          for i = 1, n do parts[i] = tostring(select(i, ...)) end
          __jyx3_log("warn", table.concat(parts, " "))
        end,

        hook = function(hookName, handler, opts)
          assert(type(hookName) == "string" and #hookName > 0, "jyx3.hook: hookName 必须为非空字符串")
          assert(type(handler) == "function", "jyx3.hook: 第 2 个参数 handler 必须为函数")
          opts = type(opts) == "table" and opts or {}
          __jyx3_hook_seq = __jyx3_hook_seq + 1
          local id = tostring(opts.id or ("hook_" .. __jyx3_hook_seq))
          local priority = tonumber(opts.priority) or 0
          local chain = __jyx3_hooks[hookName]
          if not chain then
            chain = {}
            __jyx3_hooks[hookName] = chain
          end
          for i = #chain, 1, -1 do
            if chain[i].id == id then
              table.remove(chain, i)
            end
          end
          table.insert(chain, {
            id = id,
            priority = priority,
            order = __jyx3_hook_seq,
            fn = handler,
          })
          sortHookChain(chain)
          __jyx3_notify_hook_registered(hookName, id, priority)
          return id
        end,

        unhook = function(hookName, id)
          local chain = __jyx3_hooks[hookName]
          if not chain then return false end
          for i = #chain, 1, -1 do
            if chain[i].id == id then
              table.remove(chain, i)
              __jyx3_notify_hook_removed(hookName, id, #chain)
              return true
            end
          end
          return false
        end,

        on = function(eventName, handler, opts)
          return jyx3.hook(eventName, function(ctx, next)
            handler(ctx)
            if type(next) == "function" then
              return next(ctx)
            end
          end, opts)
        end,

        off = function(eventName, id)
          return jyx3.unhook(eventName, id)
        end,

        api = {
          register = function(name, fn, meta)
            assert(type(name) == "string" and name:match("^[A-Za-z_][A-Za-z0-9_]*$"),
              "jyx3.api.register: API 名称必须为合法 Lua 标识符")
            assert(type(fn) == "function", "jyx3.api.register: 第 2 个参数必须为函数")
            __jyx3_custom_apis[name] = fn
            _G[name] = fn
            __jyx3_notify_api_registered(name, type(meta) == "table" and meta or nil)
            return name
          end,

          unregister = function(name)
            __jyx3_custom_apis[name] = nil
            __jyx3_notify_api_removed(name)
          end,

          has = function(name)
            return __jyx3_custom_apis[name] ~= nil
          end,

          list = function()
            local out = {}
            for k in pairs(__jyx3_custom_apis) do
              table.insert(out, k)
            end
            table.sort(out)
            return out
          end,
        },

        console = {
          register = function(cmdName, handler, meta)
            assert(type(cmdName) == "string" and #cmdName > 0, "jyx3.console.register: 指令名不能为空")
            assert(type(handler) == "function", "jyx3.console.register: 处理器必须为函数")
            local key = string.lower(cmdName)
            __jyx3_console_cmds[key] = handler
            __jyx3_notify_console_registered(cmdName, type(meta) == "table" and meta or nil)
          end,
          unregister = function(cmdName)
            local key = string.lower(tostring(cmdName or ""))
            __jyx3_console_cmds[key] = nil
            __jyx3_notify_console_removed(cmdName)
          end,
        },

        data = {
          meta = __jyx3_data_meta(),
          characters = makeLazyDataProxy("characters"),
          skills = makeLazyDataProxy("skills"),
          items = makeLazyDataProxy("items"),
          scenes = makeLazyDataProxy("scenes"),
          battles = makeLazyDataProxy("battles"),
          shops = makeLazyDataProxy("shops"),
          listCharacters = function() return __jyx3_data_list("characters") end,
          listSkills = function() return __jyx3_data_list("skills") end,
          listItems = function() return __jyx3_data_list("items") end,
          listScenes = function() return __jyx3_data_list("scenes") end,
          listBattles = function() return __jyx3_data_list("battles") end,
          listShops = function() return __jyx3_data_list("shops") end,
        },

        state = {
          getSceneId = function() return __jyx3_state_scene_id() end,
          getSilver = function() return __jyx3_state_silver() end,
          setSilver = function(n) __jyx3_state_set_silver(n) end,
          addSilver = function(delta) __jyx3_state_set_silver(__jyx3_state_silver() + (tonumber(delta) or 0)) end,
          getParty = function() return __jyx3_state_party() end,
          getRole = function(rid) return __jyx3_state_role(rid) end,
          updateRole = function(rid, patch) return __jyx3_state_update_role(rid, patch) end,
          getInventory = function() return __jyx3_state_inventory() end,
          getItemCount = function(iid) return __jyx3_state_item_count(iid) end,
          hasItem = function(iid) return __jyx3_state_item_count(iid) > 0 end,
          addItem = function(iid, cnt, showHint) __jyx3_state_add_item(iid, cnt or 1, showHint) end,
          getFlag = function(k) return __jyx3_state_get_flag(k) end,
          setFlag = function(k, v) __jyx3_state_set_flag(k, tostring(v or "")) end,
          getFlagInt = function(k) return __jyx3_state_get_flag_int(k) end,
          setFlagInt = function(k, v) __jyx3_state_set_flag_int(k, tonumber(v) or 0) end,
          getModData = function(k, defaultVal)
            local v = __jyx3_state_get_mod_data(k)
            if v == nil then return defaultVal end
            return v
          end,
          setModData = function(k, v) __jyx3_state_set_mod_data(k, v) end,
          appendLog = function(t) __jyx3_state_append_log(tostring(t or "")) end,
          getLogs = function() return __jyx3_state_get_logs() end,
          toast = function(msg, tone) __jyx3_state_toast(tostring(msg or ""), tone) end,
          autoSave = function() __jyx3_state_auto_save() end,
          teleport = function(sid) __jyx3_state_teleport(tostring(sid)) end,
        },

        battle = {
          isInBattle = function() return __jyx3_battle_active() end,
          getUnits = function() return __jyx3_battle_units() end,
          getUnit = function(uid) return __jyx3_battle_unit(uid) end,
          getUnitByRole = function(rid) return __jyx3_battle_unit_by_role(rid) end,
          getAliveUnits = function(team)
            local all = __jyx3_battle_units()
            local out = {}
            for _, u in ipairs(all) do
              if u.alive and (team == nil or u.team == team) then
                table.insert(out, u)
              end
            end
            return out
          end,
          getBuff = function(uid, bid) return __jyx3_battle_get_buff(uid, bid) end,
          hasBuff = function(uid, bid) return __jyx3_battle_get_buff(uid, bid) > 0 end,
          setBuff = function(uid, bid, stacks) return __jyx3_battle_set_buff(uid, bid, stacks or 1) end,
          addBuff = function(uid, bid, delta) return __jyx3_battle_add_buff(uid, bid, delta or 1) end,
          removeBuff = function(uid, bid) __jyx3_battle_remove_buff(uid, bid) end,
          clearBuffs = function(uid, prefix) __jyx3_battle_clear_buffs(uid, prefix) end,
          getBuffs = function(uid) return __jyx3_battle_get_buffs(uid) end,
          getBuffByRole = function(rid, bid)
            local u = __jyx3_battle_unit_by_role(rid)
            if not u then return 0 end
            return __jyx3_battle_get_buff(u.unitId, bid)
          end,
          hasBuffByRole = function(rid, bid)
            local u = __jyx3_battle_unit_by_role(rid)
            if not u then return false end
            return __jyx3_battle_get_buff(u.unitId, bid) > 0
          end,
          setBuffByRole = function(rid, bid, stacks)
            local u = __jyx3_battle_unit_by_role(rid)
            if not u then return 0 end
            return __jyx3_battle_set_buff(u.unitId, bid, stacks or 1)
          end,
          addBuffByRole = function(rid, bid, delta)
            local u = __jyx3_battle_unit_by_role(rid)
            if not u then return 0 end
            return __jyx3_battle_add_buff(u.unitId, bid, delta or 1)
          end,
          removeBuffByRole = function(rid, bid)
            local u = __jyx3_battle_unit_by_role(rid)
            if u then __jyx3_battle_remove_buff(u.unitId, bid) end
          end,
          getUnitTag = function(uid, key) return __jyx3_battle_get_tag(uid, key) end,
          setUnitTag = function(uid, key, val) __jyx3_battle_set_tag(uid, key, val) end,
          queueExtraTurn = function(uid) return __jyx3_battle_queue_extra_turn(uid) end,
          spawnUnit = function(opts) return __jyx3_battle_spawn_unit(opts) end,
          addPopup = function(col, row, text, tone) __jyx3_battle_add_popup(col, row, text, tone) end,
          addUnitPopup = function(uid, text, tone)
            local u = __jyx3_battle_unit(uid)
            if u then __jyx3_battle_add_popup(u.col, u.row, text, tone) end
          end,
          addLog = function(text) __jyx3_battle_add_log(text) end,
        },

        storage = {
          get = function(k, defaultVal)
            local v = __jyx3_storage_get(k)
            if v == nil then return defaultVal end
            return v
          end,
          set = function(k, v) __jyx3_storage_set(k, v) end,
          remove = function(k) __jyx3_storage_remove(k) end,
          has = function(k) return __jyx3_storage_get(k) ~= nil end,
          keys = function() return __jyx3_storage_keys() end,
          clear = function() __jyx3_storage_clear() end,
        },

        ui = {
          openPanel = function(panelId, params)
            __jyx3_ui_open_panel(panelId, type(params) == "table" and params or nil)
          end,
          closePanel = function(panelId)
            __jyx3_ui_close_panel(panelId)
          end,
          refreshPanel = function()
            __jyx3_ui_refresh_panel()
          end,
          getOpenPanelId = function()
            return __jyx3_ui_open_panel_id()
          end,
        },
      }

      -- Virtual sandboxed require() over mod.luaScripts (+ built-in "jyx3" module)
      package.preload["jyx3"] = function() return jyx3 end
      local __loading_modules = {}
      local function __jyx3_virtual_searcher(modName)
        local resolved = __jyx3_resolve_module(modName)
        if not resolved then
          return "\\n\\t未在 MOD 脚本库中找到模块 '" .. tostring(modName) .. "'"
        end
        if __loading_modules[resolved.key] then
          error("检测到循环 require 模块: " .. tostring(resolved.key))
        end
        local chunk, err = load(resolved.source, "@" .. resolved.key .. ".lua", "t", _G)
        if not chunk then
          error("加载模块 " .. resolved.key .. ".lua 语法错误: " .. tostring(err))
        end
        return function()
          __loading_modules[resolved.key] = true
          local ok, res = pcall(chunk)
          __loading_modules[resolved.key] = nil
          if not ok then error(res) end
          return res
        end
      end
      package.searchers = { package.searchers[1], __jyx3_virtual_searcher }

      -- Isolated event runner helper (runs event script with child env that sees _G + custom APIs)
      function __jyx3_run_event_chunk(source, chunkName, invokeFnName)
        local env = setmetatable({}, {
          __index = function(_, k)
            local api = __jyx3_custom_apis[k]
            if api ~= nil then return api end
            return _G[k]
          end,
          __newindex = function(t, k, v)
            rawset(t, k, v)
          end,
        })
        local chunk, err = load(source, "@" .. tostring(chunkName or "event") .. ".lua", "t", env)
        if not chunk then
          error(err)
        end
        chunk()
        if invokeFnName and invokeFnName ~= "" then
          local fn = env[invokeFnName] or _G[invokeFnName]
          if type(fn) == "function" then
            return fn()
          end
        end
      end

      -- Invoke a registered custom Lua API (supports yielding inside coroutine)
      function __jyx3_call_custom_api(apiName, argsTbl)
        local fn = __jyx3_custom_apis[apiName]
        if type(fn) ~= "function" then
          error("未注册的自定义 Lua API: " .. tostring(apiName))
        end
        local list = type(argsTbl) == "table" and argsTbl or {}
        return fn(table.unpack(list))
      end

      -- Dispatch a registered jyx3.console command
      function __jyx3_run_console_cmd(cmdKey, argsTbl, raw)
        local fn = __jyx3_console_cmds[string.lower(tostring(cmdKey or ""))]
        if type(fn) ~= "function" then
          return nil
        end
        local res = fn(argsTbl or {}, raw or "")
        if type(res) == "table" then
          return res
        end
        return { handled = true, message = type(res) == "string" and res or nil }
      end
    `);

    // 2. Install JYX2/JYX3 story bridge with hookable bridge.* dispatch
    await installJyx2LuaBridge(lua, () => this.activeBridgeHost, { enableBridgeHooks: true });

    // Cache sync dispatchers
    this.dispatchHookSyncFn = lua.global.get('__jyx3_dispatch_hook') as typeof this.dispatchHookSyncFn;
    this.emitHookSyncFn = lua.global.get('__jyx3_emit_hook') as typeof this.emitHookSyncFn;

    // 3. Boot all MOD Core Extension scripts in deterministic order
    for (const key of this.bootScriptKeys) {
      const raw = modScripts[key];
      if (typeof raw !== 'string') continue;
      const source = raw.replace(/^\uFEFF/, '');
      this.loadingScriptKey = key;
      try {
        lua.global.set('__jyx3_boot_src', source);
        lua.global.set('__jyx3_boot_name', `@${key}.lua`);
        await lua.doString(`
          local chunk, err = load(__jyx3_boot_src, __jyx3_boot_name, "t", _G)
          if not chunk then error(err) end
          chunk()
        `);
      } catch (err) {
        const parsed = parseLuaErrorLocation((err as Error)?.message ?? String(err), key);
        this.pushLog('error', `加载核心扩展 ${key}.lua 失败: ${parsed.message}`, parsed.scriptKey);
        this.loadErrors.push({
          scriptKey: parsed.scriptKey,
          line: parsed.line,
          column: 1,
          severity: 'error',
          code: 'JYX3_CORE_BOOT_ERROR',
          message: parsed.message,
          source: 'jyx3-runtime',
        });
      } finally {
        this.loadingScriptKey = undefined;
      }
    }
  }

  hasHook(hookName: string): boolean {
    return !this.disposed && this.activeHookNames.has(hookName);
  }

  withActiveBattle<T>(state: BattleState, fn: () => T): T {
    this.battleStateStack.push(state);
    try {
      return fn();
    } finally {
      this.battleStateStack.pop();
    }
  }

  invokeHookSync<TCtx extends Record<string, unknown>, TRes>(
    hookName: string,
    ctx: TCtx,
    defaultImpl: (ctx: TCtx) => TRes
  ): TRes {
    if (this.disposed || !this.activeHookNames.has(hookName) || !this.dispatchHookSyncFn) {
      return defaultImpl(ctx);
    }
    try {
      const result = this.dispatchHookSyncFn(hookName, sanitizeForLua(ctx), (nextCtx: unknown) => {
        const resolvedCtx = (nextCtx && typeof nextCtx === 'object' ? nextCtx : ctx) as TCtx;
        return sanitizeForLua(defaultImpl(resolvedCtx));
      });
      return result as TRes;
    } catch (err) {
      this.pushLog(
        'error',
        `[Hook:${hookName}] 同步执行异常，已回退默认逻辑: ${(err as Error)?.message ?? String(err)}`
      );
      return defaultImpl(ctx);
    }
  }

  emitHookSync<TCtx extends Record<string, unknown>>(hookName: string, ctx: TCtx): void {
    if (this.disposed || !this.activeHookNames.has(hookName) || !this.emitHookSyncFn) {
      return;
    }
    try {
      this.emitHookSyncFn(hookName, sanitizeForLua(ctx));
    } catch (err) {
      this.pushLog('error', `[Event:${hookName}] ${(err as Error)?.message ?? String(err)}`);
    }
  }

  /**
   * Runs a story/event Lua script inside this persistent VM so it can call ALL MOD-registered
   * custom Lua APIs (`jyx3.api.register(...)`), `require("lib/...")`, and `bridge.*` hooks,
   * while yielding cleanly on async UI/battle calls (`Talk`, `TryBattle`, etc.).
   */
  async runEventScript(
    rawScript: string,
    bridgeHost: Jyx2LuaBridgeHost,
    opts?: { scriptName?: string; invokeFnName?: string }
  ): Promise<void> {
    if (this.disposed) return;
    const script = rawScript.replace(/^\uFEFF/, '');
    const prevHost = this.activeBridgeHost;
    this.activeBridgeHost = bridgeHost;
    try {
      this.lua.global.set('__jyx3_ev_src', script);
      this.lua.global.set('__jyx3_ev_name', opts?.scriptName ?? 'event');
      this.lua.global.set('__jyx3_ev_fn', opts?.invokeFnName ?? '');
      await this.lua.doString(
        `return __jyx3_run_event_chunk(__jyx3_ev_src, __jyx3_ev_name, __jyx3_ev_fn)`
      );
    } finally {
      this.activeBridgeHost = prevHost;
    }
  }

  /**
   * Calls a MOD-registered custom Lua API by name (supports both sync and coroutine-yielding APIs).
   */
  async callCustomApi(
    apiName: string,
    args: unknown[] = [],
    bridgeHost?: Jyx2LuaBridgeHost
  ): Promise<unknown> {
    if (this.disposed || !this.registeredApis.has(apiName)) {
      return undefined;
    }
    const prevHost = this.activeBridgeHost;
    if (bridgeHost) this.activeBridgeHost = bridgeHost;
    try {
      this.lua.global.set('__jyx3_call_api_name', apiName);
      this.lua.global.set('__jyx3_call_api_args', args);
      return await this.lua.doString(
        `return __jyx3_call_custom_api(__jyx3_call_api_name, __jyx3_call_api_args)`
      );
    } finally {
      this.activeBridgeHost = prevHost;
    }
  }

  /**
   * Runs `console.onCommand` hook and/or registered `jyx3.console` commands.
   */
  async runConsoleCommand(
    rawCmd: string,
    bridgeHost?: Jyx2LuaBridgeHost
  ): Promise<{ handled: boolean; closeConsole?: boolean; message?: string }> {
    if (this.disposed) return { handled: false };
    const trimmed = rawCmd.trim();
    if (!trimmed) return { handled: false };
    const parts = trimmed.split(/\s+/);
    const cmd = parts[0] ?? '';
    const args = parts.slice(1);
    const cmdLower = cmd.toLowerCase();

    const prevHost = this.activeBridgeHost;
    if (bridgeHost) this.activeBridgeHost = bridgeHost;
    try {
      // 1. Check `console.onCommand` override hook first
      if (this.hasHook('console.onCommand')) {
        const res = this.invokeHookSync(
          'console.onCommand',
          { raw: trimmed, cmd, args },
          () => ({ handled: false as boolean })
        ) as { handled?: boolean; closeConsole?: boolean; message?: string } | null;
        if (res && res.handled) {
          return {
            handled: true,
            closeConsole: Boolean(res.closeConsole),
            message: typeof res.message === 'string' ? res.message : undefined,
          };
        }
      }

      // 2. Check registered `jyx3.console.register(cmd, fn)` command
      if (this.registeredConsoleCmds.has(cmdLower)) {
        this.lua.global.set('__jyx3_cmd_key', cmdLower);
        this.lua.global.set('__jyx3_cmd_args', args);
        this.lua.global.set('__jyx3_cmd_raw', trimmed);
        const res = (await this.lua.doString(
          `return __jyx3_run_console_cmd(__jyx3_cmd_key, __jyx3_cmd_args, __jyx3_cmd_raw)`
        )) as { handled?: boolean; closeConsole?: boolean; message?: string } | null;
        if (res) {
          return {
            handled: res.handled !== false,
            closeConsole: Boolean(res.closeConsole),
            message: typeof res.message === 'string' ? res.message : undefined,
          };
        }
      }
      return { handled: false };
    } catch (err) {
      return {
        handled: true,
        message: `自定义控制台指令异常: ${(err as Error)?.message ?? String(err)}`,
      };
    } finally {
      this.activeBridgeHost = prevHost;
    }
  }

  hasCustomApi(name: string): boolean {
    return !this.disposed && this.registeredApis.has(name);
  }

  getBootScriptKeys(): string[] {
    return [...this.bootScriptKeys];
  }

  getRegisteredHooks(): RegisteredHookSummary[] {
    return [...this.registeredHooks];
  }

  getRegisteredApis(): CustomLuaApiMeta[] {
    return Array.from(this.registeredApis.values());
  }

  getRegisteredConsoleCommands(): CustomConsoleCommandMeta[] {
    return Array.from(this.registeredConsoleCmds.values());
  }

  getLoadErrors(): ModExtensionDiagnostic[] {
    return [...this.loadErrors];
  }

  getLogs(): ModExtensionLogEntry[] {
    return [...this.logs];
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.activeHookNames.clear();
    this.dispatchHookSyncFn = null;
    this.emitHookSyncFn = null;
    try {
      this.lua.global.close();
    } catch {
      // ignore double-close
    }
  }
}
