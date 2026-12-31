import { isModNetUrlAllowed, performModNetRequest } from './modNet';
import { transform } from 'sucrase';
import { getLocale, interpolate, t, tMod } from '../i18n';
import type {
  CoreHookInvoker,
  CustomConsoleCommandMeta,
  CustomLuaApiMeta,
  ModExtensionHostAdapter,
  ModExtensionLogEntry,
  ModHotkeySpec,
  ModSettingValue,
  RegisteredHookSummary,
} from '../extensions/coreHookTypes';
import {
  modSettingStorageKey,
  normalizeModSettingEntries,
  resolveModSettingValue,
  sanitizeHotkeySpec,
} from '../extensions/modUiInput';
import { createPanelResultBroker } from './panelResultBroker';
import type { BattleState, BattleUnit, GridCoord } from '../presets/classicWuxia/battleEngine';
import * as battleModule from '../presets/classicWuxia/battleEngine';
import {
  applyBuffToBearer,
  getBuffDef,
  listBuffBadges,
  listBuffDefs,
  pruneBuffTurns,
  setBuffTurnsOn,
} from '../battle/battleBuffs';
import * as rpgModule from '../presets/classicWuxia/roleLogic';
import * as eventsModule from '../events/eventRunner';
import * as schemaModule from '../schema/modSchema';
import * as i18nModule from '../i18n';
import {
  ENGINE_API_VERSION,
  ENGINE_OVERRIDE_NAMES,
  clearEngineOverrides,
  registerEngineOverride,
  setEngineOverrideErrorListener,
  type EngineOverrideErrorInfo,
  type EngineOverrideFn,
} from './engineOverrides';
import {
  ENGINE_FRAME_CALLBACK_WARN_MS,
  createMemoryEngineFs,
  type EngineHostBindings,
} from './engineHost';
import { hasEnginePermission } from './enginePermissionPolicy';
import { ModRulesSchema, type CustomTableDef, type CustomTableRow, type ModPackage, type ModRules } from '../schema/modSchema';
import { getModRules, mergeModRules, SAVE_RULES_KEY } from '../rules/modRules';
import {
  createStoryContext,
  type StoryContext,
  defineCustomPanel,
  defineEvent,
  defineMod,
  defineRules,
  type CoreHookName,
  type Jyx3BattleQuerySdk,
  type SupportEffect,
  type Jyx3EngineSdk,
  type Jyx3Sdk,
  type ModEntryDefinition,
  type StoryBridgeHost,
} from '../../sdk';
import {
  computeScriptsContentHash,
  normalizeScriptKey,
  parseEventTriggerRef,
  resolveModEntryScriptKey,
} from './triggerResolver';

interface HookRegistration {
  id: string;
  hookName: string;
  priority: number;
  kind: 'override' | 'event';
  handler: (ctx: unknown, next: (ctx: unknown) => unknown) => unknown;
  scriptKey?: string;
  order: number;
}

type ConsoleReturn =
  | string
  | { handled?: boolean; message?: string; closeConsole?: boolean }
  | void;

type CompiledModuleFn = (
  require: (id: string) => unknown,
  exports: Record<string, unknown>,
  module: { exports: unknown }
) => void;

export interface TsModRuntimeOptions {
  /** Override entry script key (defaults to `resolveModEntryScriptKey(mod)`). */
  entryScriptKey?: string | null;
  /**
   * Permissions the player granted (see enginePermissionPolicy.ts). `engine` exposes
   * `jyx3.engine`; it is honored only when the MOD also declares it in `meta.permissions`.
   */
  grantedPermissions?: readonly string[];
  /** App-layer bindings behind `jyx3.engine` (stores, renderer, host globals, files). */
  engineHost?: EngineHostBindings;
  /**
   * Validation dry run: `jyx3.engine.override` records registrations without touching the
   * global override registry, so validating a MOD never alters a running game.
   */
  engineDryRun?: boolean;
}

/** Live runtimes by override owner id, so override failures reach the right MOD log. */
const runtimesByOwner = new Map<string, TsModRuntime>();
let runtimeOwnerSeq = 0;

function routeEngineOverrideError(info: EngineOverrideErrorInfo): void {
  runtimesByOwner.get(info.owner)?.reportEngineOverrideError(info);
}

const SHADOWED_GLOBALS = [
  'window',
  'document',
  'globalThis',
  'self',
  'localStorage',
  'sessionStorage',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
] as const;

function createDefaultHostAdapter(mod: ModPackage): ModExtensionHostAdapter {
  const flags = new Map<string, string>();
  const modData = new Map<string, unknown>();
  const storage = new Map<string, unknown>();
  const logs: string[] = [];
  let silver = 0;
  let openPanelId: string | null = null;
  let vfxEnabled = true;
  const panelResults = createPanelResultBroker();
  return {
    getMod: () => mod,
    getSceneId: () => mod.startSceneId ?? '0',
    getSilver: () => silver,
    setSilver: (v) => { silver = v; },
    getParty: () => [],
    getInventory: () => [],
    getItemCount: () => 0,
    getFlag: (k) => flags.get(k) ?? '',
    setFlag: (k, v) => { flags.set(k, v); },
    getFlagInt: (k) => Number.parseInt(flags.get(k) ?? '0', 10) || 0,
    setFlagInt: (k, v) => { flags.set(k, String(Math.trunc(v))); },
    getModData: (k) => modData.get(k),
    setModData: (k, v) => { modData.set(k, v); },
    appendLog: (t) => { logs.push(t); },
    getLogs: () => logs,
    storageGet: (k) => storage.get(k),
    storageSet: (k, v) => { storage.set(k, v); },
    storageRemove: (k) => { storage.delete(k); },
    storageKeys: () => Array.from(storage.keys()),
    storageClear: () => { storage.clear(); },
    openCustomPanel: (panelId) => {
      if (openPanelId && openPanelId !== panelId) panelResults.settle(openPanelId);
      openPanelId = panelId;
      return panelResults.wait(panelId);
    },
    closeCustomPanel: (panelId, result) => {
      if (!openPanelId || (panelId && openPanelId !== panelId)) return;
      const closed = openPanelId;
      openPanelId = null;
      panelResults.setResult(closed, result);
      panelResults.settle(closed);
    },
    setBattleVfxEnabled: (enabled) => { vfxEnabled = enabled; },
    isBattleVfxEnabled: () => vfxEnabled,
    refreshCustomPanel: () => {},
    getOpenCustomPanelId: () => openPanelId,
  };
}

/** Resolves a relative or root-based TS import specifier inside `mod.scripts`. */
export function resolveVirtualImportPath(
  fromScriptKey: string,
  specifier: string,
  scripts: Record<string, string>
): string | null {
  const cleanSpec = specifier.trim().replace(/\\/g, '/');
  let basePath: string;
  if (cleanSpec.startsWith('./') || cleanSpec.startsWith('../')) {
    const parts = normalizeScriptKey(fromScriptKey).split('/');
    parts.pop();
    for (const seg of cleanSpec.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    basePath = parts.join('/');
  } else {
    basePath = normalizeScriptKey(cleanSpec);
  }
  const norm = normalizeScriptKey(basePath);
  for (const candidate of [norm, `${norm}/index`]) {
    if (typeof scripts[candidate] === 'string') return candidate;
  }
  return null;
}

function makeLazyDataProxy<T extends { id: string }>(
  getter: () => T[]
): Readonly<Record<string, T | undefined>> {
  return new Proxy({} as Record<string, T | undefined>, {
    get: (_target, prop) => (typeof prop === 'string' ? getter().find((x) => x.id === prop) : undefined),
    ownKeys: () => getter().map((x) => x.id),
    getOwnPropertyDescriptor: (_target, prop) => {
      if (typeof prop !== 'string') return undefined;
      const item = getter().find((x) => x.id === prop);
      return item ? { enumerable: true, configurable: true, value: item } : undefined;
    },
  });
}

/**
 * Pure TypeScript MOD runtime powered by `sucrase` type stripping + virtual module loader.
 * Zero WASM overhead: synchronous Core Hooks, native `async/await` event scripts, and live hot reload.
 */
const SCENE_WEATHER_PARTICLES = new Set(['none', 'motes', 'blossom', 'snow', 'firefly', 'embers', 'dust', 'rain', 'hail']);
const SCENE_WEATHER_GROUND_EFFECTS = new Set(['none', 'bounce', 'ripple', 'settle']);
const SCENE_WEATHER_THEMES = new Set(['village', 'bamboo', 'manor', 'world', 'altar', 'snow', 'night_inn']);
const SCENE_WEATHER_RANGES: Record<string, [number, number]> = {
  particleDensity: [0, 2],
  secondaryParticleDensity: [0, 2],
  particleScale: [0.2, 5],
  secondaryParticleScale: [0.2, 5],
  particleTextureRatio: [0, 1],
  secondaryParticleTextureRatio: [0, 1],
  groundCover: [0, 1],
  groundTileScale: [0.02, 2],
  fogDensity: [0, 0.05],
  windStrength: [0, 3],
  exposure: [0.5, 2],
  saturation: [0, 1.8],
  sunElevation: [2, 88],
  sunAzimuth: [0, 360],
  sunIntensity: [0, 4],
};

function sanitizeTextureSpec(value: unknown): string | string[] | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .slice(0, 8);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  return undefined;
}

/** Keeps only known `sdk.game.setSceneWeather` fields, clamped to the scene atmosphere ranges. */
export function sanitizeSceneWeather(weather: unknown): Record<string, unknown> | null {
  if (!weather || typeof weather !== 'object') return null;
  const src = weather as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof src.particleMode === 'string' && SCENE_WEATHER_PARTICLES.has(src.particleMode)) {
    out.particleMode = src.particleMode;
  }
  if (typeof src.secondaryParticleMode === 'string' && SCENE_WEATHER_PARTICLES.has(src.secondaryParticleMode)) {
    out.secondaryParticleMode = src.secondaryParticleMode;
  }
  if (typeof src.particleGroundEffect === 'string' && SCENE_WEATHER_GROUND_EFFECTS.has(src.particleGroundEffect)) {
    out.particleGroundEffect = src.particleGroundEffect;
  }
  if (
    typeof src.secondaryParticleGroundEffect === 'string' &&
    SCENE_WEATHER_GROUND_EFFECTS.has(src.secondaryParticleGroundEffect)
  ) {
    out.secondaryParticleGroundEffect = src.secondaryParticleGroundEffect;
  }
  const pTex = sanitizeTextureSpec(src.particleTexture);
  if (pTex !== undefined) out.particleTexture = pTex;
  const spTex = sanitizeTextureSpec(src.secondaryParticleTexture);
  if (spTex !== undefined) out.secondaryParticleTexture = spTex;
  if (typeof src.groundTexture === 'string') {
    const trimmed = src.groundTexture.trim();
    if (trimmed) out.groundTexture = trimmed;
  }
  if (typeof src.hideGroundFoliage === 'boolean') {
    out.hideGroundFoliage = src.hideGroundFoliage;
  }
  if (typeof src.applyInBattle === 'boolean') {
    out.applyInBattle = src.applyInBattle;
  }
  for (const [key, [min, max]] of Object.entries(SCENE_WEATHER_RANGES)) {
    const v = Number(src[key]);
    if (src[key] !== undefined && src[key] !== null && Number.isFinite(v)) out[key] = Math.min(max, Math.max(min, v));
  }
  if (typeof src.tint === 'string' && /^#[0-9a-f]{6}$/i.test(src.tint)) out.tint = src.tint;
  if (typeof src.groundTint === 'string' && /^#[0-9a-f]{6}$/i.test(src.groundTint)) out.groundTint = src.groundTint;
  if (typeof src.sunColor === 'string' && /^#[0-9a-f]{6}$/i.test(src.sunColor)) out.sunColor = src.sunColor;
  if (typeof src.ambientColor === 'string' && /^#[0-9a-f]{6}$/i.test(src.ambientColor)) out.ambientColor = src.ambientColor;
  if (typeof src.fogColor === 'string' && /^#[0-9a-f]{6}$/i.test(src.fogColor)) out.fogColor = src.fogColor;
  if (typeof src.theme === 'string' && SCENE_WEATHER_THEMES.has(src.theme)) out.theme = src.theme;
  if (src.sceneVariant === null) {
    out.sceneVariant = null;
  } else if (typeof src.sceneVariant === 'string') {
    const trimmed = src.sceneVariant.trim();
    if (trimmed) out.sceneVariant = trimmed;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export class TsModRuntime implements CoreHookInvoker {
  /** `sdk.battle.query`: read-only tactical helpers over a snapshot of the live battle. */
  private createBattleQuery(getState: () => BattleState | null): Jyx3BattleQuerySdk {
    const cell = (c: GridCoord | undefined | null): GridCoord | undefined =>
      c && Number.isFinite(Number(c.col)) && Number.isFinite(Number(c.row))
        ? { col: Math.trunc(Number(c.col)), row: Math.trunc(Number(c.row)) }
        : undefined;
    const snapshot = (): BattleState | null => {
      const st = getState();
      return st ? structuredClone(st) : null;
    };
    const unitIn = (st: BattleState, id: string, from?: GridCoord) => {
      const u = st.units.find((x) => x.unitId === String(id));
      const at = cell(from);
      if (u && at) {
        u.col = at.col;
        u.row = at.row;
      }
      return u;
    };
    const skillOf = (u: BattleUnit, skillId: string) => {
      const skill = this.adapter.getMod().skills.find((s) => s.id === String(skillId));
      const level = u.role.skills.find((s) => s.skillId === String(skillId))?.level ?? 1;
      return skill ? { skill, level } : undefined;
    };
    // Previews run the real action on a snapshot: hooks see `isEstimate: true`, events are muted.
    const estimator: CoreHookInvoker = {
      hasHook: (name) => this.hasHook(name),
      invokeHookSync: (name, ctx, def) => this.invokeHookSync(name, { ...ctx, isEstimate: true }, def),
      emitHookSync: () => undefined,
      withActiveBattle: (st, fn) => this.withActiveBattle(st, fn),
    };
    const simulateOn = (
      id: string,
      targetId: string,
      from: GridCoord | undefined,
      act: (st: BattleState, caster: BattleUnit, target: BattleUnit) => { ok: boolean; state: BattleState }
    ): SupportEffect | null => {
      const st = snapshot();
      if (!st) return null;
      const caster = st.units.find((u) => u.unitId === String(id) && u.alive);
      const target = st.units.find((u) => u.unitId === String(targetId));
      if (!caster || !target) return null;
      const at = cell(from);
      if (at) {
        caster.col = at.col;
        caster.row = at.row;
      }
      // Act as if it were the caster's fresh turn.
      const idx = st.turnOrder.indexOf(caster.unitId);
      if (idx < 0) return null;
      st.activeUnitIndex = idx;
      st.status = 'ongoing';
      caster.hasActed = false;
      const before = { hp: target.role.hp, hurt: target.role.hurt, poison: target.role.poison, mp: target.role.mp, tili: caster.role.tili };
      const res = act(st, caster, target);
      if (!res.ok) return null;
      const t2 = res.state.units.find((u) => u.unitId === target.unitId);
      const c2 = res.state.units.find((u) => u.unitId === caster.unitId);
      if (!t2 || !c2) return null;
      return {
        hp: t2.role.hp - before.hp,
        hurt: t2.role.hurt - before.hurt,
        poison: t2.role.poison - before.poison,
        mp: t2.role.mp - before.mp,
        tili: Math.max(0, before.tili - c2.role.tili),
      };
    };
    return {
      getState: () => snapshot(),
      getGrid: () => {
        const st = getState();
        return st ? { cols: st.grid.cols, rows: st.grid.rows } : null;
      },
      isCellBlocked: (c) => {
        const st = getState();
        const at = cell(c);
        return !st || !at || battleModule.isCellBlocked(st.grid, at);
      },
      getUnitAt: (c) => {
        const st = snapshot();
        const at = cell(c);
        return st && at ? st.units.find((u) => u.alive && u.col === at.col && u.row === at.row) : undefined;
      },
      getMovePoints: (id) => {
        const st = snapshot();
        const u = st && unitIn(st, id);
        return u ? battleModule.getMovePoints(u, this.adapter.getMod(), this) : 0;
      },
      getReachableCells: (id) => {
        const st = snapshot();
        return st ? battleModule.getReachableCells(st, String(id), this.adapter.getMod(), this) : [];
      },
      findPath: (id, to, from) => {
        const st = snapshot();
        const u = st && unitIn(st, id);
        const dest = cell(to);
        if (!st || !u || !dest) return null;
        const path = battleModule.findPath(st, u.unitId, cell(from) ?? { col: u.col, row: u.row }, dest);
        return path.length > 0 ? path : null;
      },
      getCastableCells: (id, skillId, from) => {
        const st = snapshot();
        const u = st && unitIn(st, id, from);
        const sk = u && skillOf(u, skillId);
        return st && u && sk ? battleModule.getCastableTargets(u, sk.skill, st.grid, sk.level) : [];
      },
      getAffectedCells: (id, skillId, targetPos, from) => {
        const st = snapshot();
        const u = st && unitIn(st, id, from);
        const sk = u && skillOf(u, skillId);
        const target = cell(targetPos);
        return st && u && sk && target
          ? battleModule.getAffectedCells({ col: u.col, row: u.row }, target, sk.skill, st.grid, sk.level, this)
          : [];
      },
      estimateDamage: (casterId, skillId, targetUnitId, from) => {
        const st = snapshot();
        const caster = st && unitIn(st, casterId, from);
        const target = st?.units.find((u) => u.unitId === String(targetUnitId));
        const sk = caster && skillOf(caster, skillId);
        if (!st || !caster || !target || !sk) return 0;
        return battleModule.estimateSkillDamage(caster, target, sk.skill, sk.level, this.adapter.getMod(), { units: st.units, state: st }, this);
      },
      getActionTargetCells: (id, mode, itemId) => {
        const st = snapshot();
        return st
          ? battleModule.getActionTargetableCells(st, String(id), mode, itemId, this.adapter.getMod(), this)
          : [];
      },
      estimateSupport: (id, mode, targetId, from) => simulateOn(id, targetId, from, (st, caster, target) => {
        const at = { col: target.col, row: target.row };
        if (mode === 'heal') return battleModule.executeHealAction(st, caster.unitId, at, this.adapter.getMod(), () => 0.5, estimator);
        if (mode === 'depoison') return battleModule.executeDepoisonAction(st, caster.unitId, at, () => 0.5, estimator);
        return battleModule.executeUsePoison(st, caster.unitId, at, estimator);
      }),
      estimateItem: (id, itemId, targetId, from) => simulateOn(id, targetId, from, (st, caster, target) =>
        battleModule.executeItemInBattle(
          st,
          caster.unitId,
          String(itemId),
          { col: target.col, row: target.row },
          [{ itemId: String(itemId), count: 1 }],
          this.adapter.getMod(),
          () => 0.5,
          estimator
        ).result
      ),
      getActionRange: (id, mode) => {
        const st = snapshot();
        const u = st && unitIn(st, id);
        if (!u) return 0;
        const ability =
          mode === 'heal' ? u.role.heal : mode === 'depoison' ? u.role.dePoison : mode === 'use_poison' ? u.role.usePoison : u.role.anqi;
        return battleModule.getActionRange(ability, mode, u, this);
      },
    };
  }

  private mod: ModPackage;
  private scripts: Record<string, string>;
  private adapter: ModExtensionHostAdapter;
  private disposed = false;
  private readonly pendingDelays = new Set<ReturnType<typeof setTimeout>>();

  private loadingScriptKey: string | undefined;
  private readonly compiledCache = new Map<string, CompiledModuleFn>();
  private readonly moduleCache = new Map<string, { exports: unknown }>();
  private readonly hooksByName = new Map<string, HookRegistration[]>();
  private readonly registeredApis = new Map<string, { meta: CustomLuaApiMeta; fn: (...args: unknown[]) => unknown }>();
  private readonly registeredHotkeys = new Map<string, ModHotkeySpec>();
  private readonly registeredCommands = new Map<
    string,
    { meta: CustomConsoleCommandMeta; handler: (args: string[], raw: string) => ConsoleReturn | Promise<ConsoleReturn> }
  >();
  private readonly bootedScripts: string[] = [];
  private readonly logs: ModExtensionLogEntry[] = [];
  private readonly shared: Record<string, unknown> = {};
  private readonly battleStateStack: BattleState[] = [];
  private hookSeq = 0;

  private readonly sdk: Jyx3Sdk;
  private readonly sdkModuleExports: Record<string, unknown>;

  private readonly engineGranted: boolean;
  private readonly engineDryRun: boolean;
  private engineHost: EngineHostBindings;
  private readonly ownerId: string;
  private readonly engineCleanups = new Set<() => void>();
  private readonly dryRunOverrides: string[] = [];

  private constructor(mod: ModPackage, adapter?: ModExtensionHostAdapter, options?: TsModRuntimeOptions) {
    this.mod = mod;
    this.scripts = { ...(mod.scripts ?? {}) };
    this.adapter = adapter ?? createDefaultHostAdapter(mod);
    this.engineGranted =
      hasEnginePermission(mod.meta?.permissions) && hasEnginePermission(options?.grantedPermissions);
    this.engineDryRun = Boolean(options?.engineDryRun);
    this.engineHost = options?.engineHost ?? {};
    this.ownerId = `ts-mod-runtime-${++runtimeOwnerSeq}:${mod.meta?.id ?? 'unknown'}`;
    if (this.engineGranted && !this.engineDryRun) {
      runtimesByOwner.set(this.ownerId, this);
      setEngineOverrideErrorListener(routeEngineOverrideError);
    }
    this.sdk = this.createSdk();
    this.sdkModuleExports = {
      __esModule: true,
      default: this.sdk,
      jyx3: this.sdk,
      defineMod,
      defineRules,
      defineCustomPanel,
      defineEvent,
    };
  }

  static createSync(
    mod: ModPackage,
    adapter?: ModExtensionHostAdapter,
    options?: TsModRuntimeOptions
  ): TsModRuntime {
    const rt = new TsModRuntime(mod, adapter, options);
    rt.bootEntry(options?.entryScriptKey);
    return rt;
  }

  static async create(
    mod: ModPackage,
    adapter?: ModExtensionHostAdapter,
    options?: TsModRuntimeOptions
  ): Promise<TsModRuntime> {
    return TsModRuntime.createSync(mod, adapter, options);
  }

  setHostAdapter(adapter: ModExtensionHostAdapter): void { this.adapter = adapter; }
  /** Replaces the app-layer engine bindings (takes effect on the next `jyx3.engine` access). */
  setEngineHost(bindings: EngineHostBindings): void { this.engineHost = bindings; }
  /** True when this runtime exposes `jyx3.engine`. */
  hasEngineAccess(): boolean { return this.engineGranted; }
  /** Overrides recorded during a validation dry run (never registered globally). */
  getDryRunOverrides(): string[] { return [...this.dryRunOverrides]; }

  /** @internal Called by the global override registry when one of this MOD's overrides throws. */
  reportEngineOverrideError(info: EngineOverrideErrorInfo): void {
    const message = info.error instanceof Error ? info.error.message : String(info.error);
    this.pushLog(
      info.disabled ? 'error' : 'warn',
      info.disabled
        ? t('引擎覆写 {name} 连续出错，已自动停用: {message}', { name: info.name, message })
        : t('引擎覆写 {name} 出错，已回退到默认实现: {message}', { name: info.name, message })
    );
  }

  private releaseEngineResources(): void {
    for (const cleanup of [...this.engineCleanups]) {
      try {
        cleanup();
      } catch {
        // a failing unsubscribe must not block unloading
      }
    }
    this.engineCleanups.clear();
    if (!this.engineDryRun) clearEngineOverrides(this.ownerId);
    this.dryRunOverrides.length = 0;
  }

  private createEngineSdk(): Jyx3EngineSdk {
    const track = (cleanup: () => void): (() => boolean) => {
      let active = true;
      const wrapped = () => {
        if (!active) return;
        active = false;
        this.engineCleanups.delete(wrapped);
        cleanup();
      };
      this.engineCleanups.add(wrapped);
      return () => {
        const was = active;
        wrapped();
        return was;
      };
    };
    const freezeNs = (ns: object) => Object.freeze({ ...(ns as Record<string, unknown>) });
    const modules = Object.freeze({
      battle: freezeNs(battleModule),
      rpg: freezeNs(rpgModule),
      events: freezeNs(eventsModule),
      schema: freezeNs(schemaModule),
      i18n: freezeNs(i18nModule),
    });
    let fs: ReturnType<NonNullable<EngineHostBindings['createFs']>> | null = null;
    const getFs = () => {
      if (!fs) {
        const modId = this.mod.meta?.id ?? 'unknown';
        fs = this.engineHost.createFs?.(modId) ?? createMemoryEngineFs();
      }
      return fs;
    };
    const runtime = this;
    const engine: Jyx3EngineSdk = {
      apiVersion: ENGINE_API_VERSION,
      override: (name, fn) => {
        if (runtime.disposed) throw new Error(t('MOD 已卸载，无法注册引擎覆写'));
        if (runtime.engineDryRun) {
          if (!(ENGINE_OVERRIDE_NAMES as readonly string[]).includes(name)) {
            throw new Error(`Unknown engine override "${name}"`);
          }
          runtime.dryRunOverrides.push(name);
          return () => false;
        }
        const remove = registerEngineOverride(name, fn as EngineOverrideFn, runtime.ownerId);
        return track(() => {
          remove();
        });
      },
      listOverridable: () => [...ENGINE_OVERRIDE_NAMES],
      modules,
      stores: {
        game: {
          getState: () => runtime.engineHost.gameStore?.getState() ?? {},
          setState: (partial) => runtime.engineHost.gameStore?.setState(partial),
          subscribe: (listener) => {
            const unsub = runtime.engineHost.gameStore?.subscribe(listener);
            const remove = track(() => unsub?.());
            return () => {
              remove();
            };
          },
        },
      },
      renderer: {
        current: () => runtime.engineHost.getRenderer?.() ?? null,
        get three() {
          return runtime.engineHost.three;
        },
        onFrame: (cb) => {
          let warned = false;
          const unsub = runtime.engineHost.onFrame?.((delta) => {
            const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
            try {
              cb(delta);
            } catch (err) {
              runtime.pushLog('error', t('帧回调出错: {message}', { message: err instanceof Error ? err.message : String(err) }));
            }
            const spent = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
            if (!warned && spent > ENGINE_FRAME_CALLBACK_WARN_MS) {
              warned = true;
              runtime.pushLog('warn', t('帧回调耗时 {ms} 毫秒，可能在移动端造成卡顿', { ms: spent.toFixed(1) }));
            }
          });
          const remove = track(() => unsub?.());
          return () => {
            remove();
          };
        },
      },
      get host() {
        return Object.freeze({ ...(runtime.engineHost.hostGlobals?.() ?? {}) });
      },
      fs: {
        readText: (path) => getFs().readText(path),
        writeText: (path, text) => getFs().writeText(path, text),
        list: (prefix) => getFs().list(prefix),
        remove: (path) => getFs().remove(path),
      },
    };
    return Object.freeze(engine);
  }
  getSdk(): Jyx3Sdk { return this.sdk; }
  getScriptHash(): string { return computeScriptsContentHash(this.scripts); }

  reloadScripts(nextScripts: Record<string, string>, entryScriptKey?: string | null): void {
    if (this.disposed) return;
    this.scripts = { ...nextScripts };
    this.compiledCache.clear();
    this.moduleCache.clear();
    this.hooksByName.clear();
    this.registeredApis.clear();
    this.registeredCommands.clear();
    this.registeredHotkeys.clear();
    this.bootedScripts.length = 0;
    this.releaseEngineResources();
    this.bootEntry(entryScriptKey);
  }

  private bootEntry(overrideEntryKey?: string | null): void {
    const entryKey = overrideEntryKey !== undefined ? overrideEntryKey : resolveModEntryScriptKey(this.mod);
    if (!entryKey) return;
    if (typeof this.scripts[entryKey] !== 'string') {
      this.pushLog('warn', t('入口脚本 "scripts/{entryKey}.ts" 不存在，跳过核心扩展启动。', { entryKey }), entryKey);
      return;
    }
    try {
      const modExports = this.loadModule(entryKey) as
        | { default?: ModEntryDefinition | ((sdk: Jyx3Sdk) => void); setup?: (sdk: Jyx3Sdk) => void }
        | undefined;
      const defaultExport = modExports?.default;
      const prevKey = this.loadingScriptKey;
      this.loadingScriptKey = entryKey;
      try {
        if (typeof defaultExport === 'function') defaultExport(this.sdk);
        else if (defaultExport && typeof defaultExport.setup === 'function') defaultExport.setup(this.sdk);
        else if (typeof modExports?.setup === 'function') modExports.setup(this.sdk);
      } finally {
        this.loadingScriptKey = prevKey;
      }
      this.bootedScripts.push(entryKey);
    } catch (err) {
      this.pushLog(
        'error',
        t('核心入口 scripts/{entryKey}.ts 启动失败: {message}', { entryKey, message: err instanceof Error ? err.message : String(err) }),
        entryKey
      );
    }
  }

  private pushLog(level: ModExtensionLogEntry['level'], message: string, scriptKey?: string): void {
    this.logs.push({ level, message, timestamp: Date.now(), scriptKey: scriptKey ?? this.loadingScriptKey });
    if (this.logs.length > 300) this.logs.splice(0, this.logs.length - 300);
  }

  private createSdk(): Jyx3Sdk {
    const getLiveBattle = () => this.battleStateStack[this.battleStateStack.length - 1];
    const findLiveUnit = (uid: string) => getLiveBattle()?.units.find((u) => u.unitId === uid);
    const setUnitBuffValue = (u: BattleUnit, bid: string, val: number) => {
      u.buffs ??= {};
      if (val <= 0) {
        delete u.buffs[bid];
        pruneBuffTurns(u);
        return 0;
      }
      u.buffs[bid] = val;
      return val;
    };

    const registerHook = (
      hookName: string,
      kind: 'override' | 'event',
      handler: (ctx: unknown, next: (ctx: unknown) => unknown) => unknown,
      opts?: { id?: string; priority?: number }
    ): string => {
      const order = ++this.hookSeq;
      const id = opts?.id ? String(opts.id) : `hook_${order}`;
      const priority = Number.isFinite(opts?.priority) ? Number(opts?.priority) : 0;
      const list = (this.hooksByName.get(hookName) ?? []).filter((item) => item.id !== id);
      list.push({ id, hookName, priority, kind, handler, scriptKey: this.loadingScriptKey, order });
      list.sort((a, b) => b.priority - a.priority || a.order - b.order);
      this.hooksByName.set(hookName, list);
      return id;
    };

    const getAdapter = () => this.adapter;
    const lobby = this.mod.network?.steamLobby;
    const lobbyScope = lobby ? this.mod.meta.id + '/' + lobby : undefined;

    const sdk: Jyx3Sdk = {
      hook: (hookName, handler, opts) =>
        registerHook(hookName, 'override', handler as (c: unknown, n: (c: unknown) => unknown) => unknown, opts),
      on: (hookName, handler, opts) =>
        registerHook(hookName, 'event', (ctx, next) => {
          (handler as (c: unknown) => void)(ctx);
          return next(ctx);
        }, opts),
      unhook: (hookName, id) => {
        const list = this.hooksByName.get(hookName);
        if (!list) return false;
        const nextList = list.filter((h) => h.id !== id);
        if (nextList.length === list.length) return false;
        if (nextList.length === 0) this.hooksByName.delete(hookName);
        else this.hooksByName.set(hookName, nextList);
        return true;
      },
      api: {
        register: (name, fn, meta) => {
          const clean = String(name).trim();
          if (!clean) return;
          const m = typeof meta === 'string' ? { detail: meta } : meta;
          this.registeredApis.set(clean, {
            fn: fn as (...args: unknown[]) => unknown,
            meta: {
              name: clean,
              signature: m?.signature ?? `${clean}()`,
              params: m?.params,
              detail: m?.detail,
              doc: m?.doc,
              snippet: m?.snippet,
              async: m?.async,
              scriptKey: m?.scriptKey ?? this.loadingScriptKey,
            },
          });
        },
        unregister: (name) => { this.registeredApis.delete(String(name)); },
        has: (name) => this.registeredApis.has(String(name)),
        list: () => Array.from(this.registeredApis.values()).map((e) => ({ ...e.meta })),
        call: async <T = unknown>(name: string, ...args: unknown[]): Promise<T> =>
          (await this.callCustomApi(name, args)) as T,
      },
      console: {
        register: (name, handler, meta) => {
          const key = String(name).trim().toLowerCase();
          if (!key) return;
          const m = typeof meta === 'string' ? { description: meta } : meta;
          this.registeredCommands.set(key, {
            handler,
            meta: {
              name: key,
              usage: m?.usage ?? key,
              description: m?.description,
              scriptKey: m?.scriptKey ?? this.loadingScriptKey,
            },
          });
        },
      },
      state: {
        getSceneId: () => this.adapter.getSceneId?.() ?? '0',
        getSilver: () => this.adapter.getSilver?.() ?? 0,
        setSilver: (v) => this.adapter.setSilver?.(Number(v) || 0),
        getParty: () => this.adapter.getParty?.() ?? [],
        getRole: (id) => this.adapter.getRole?.(String(id)),
        updateRole: (id, patch) => this.adapter.updateRole?.(String(id), patch) ?? false,
        getInventory: () => this.adapter.getInventory?.() ?? [],
        getItemCount: (id) => this.adapter.getItemCount?.(String(id)) ?? 0,
        addItem: (id, count = 1, showHint = true) =>
          this.adapter.addItem?.(String(id), Number(count) || 0, showHint),
        getFlag: (k) => this.adapter.getFlag?.(String(k)) ?? '',
        setFlag: (k, v) => this.adapter.setFlag?.(String(k), String(v ?? '')),
        getFlagInt: (k) => {
          if (this.adapter.getFlagInt) return this.adapter.getFlagInt(String(k));
          const parsed = Number.parseInt(this.adapter.getFlag?.(String(k)) ?? '', 10);
          return Number.isFinite(parsed) ? parsed : 0;
        },
        setFlagInt: (k, v) => {
          const iv = Math.trunc(Number(v) || 0);
          if (this.adapter.setFlagInt) this.adapter.setFlagInt(String(k), iv);
          else this.adapter.setFlag?.(String(k), String(iv));
        },
        getModData: <T = unknown>(k: string) => this.adapter.getModData?.(String(k)) as T | undefined,
        setModData: (k, v) => this.adapter.setModData?.(String(k), v),
        getRules: () => getModRules(),
        setRules: (patch) => {
          if (patch === null) {
            this.adapter.setModData?.(SAVE_RULES_KEY, undefined);
            return;
          }
          const parsed = ModRulesSchema.safeParse(patch);
          if (!parsed.success) {
            throw new Error(t('sdk.state.setRules 参数无效：{message}', { message: parsed.error.issues[0]?.message ?? '' }));
          }
          const current = this.adapter.getModData?.(SAVE_RULES_KEY) as ModRules | undefined;
          this.adapter.setModData?.(SAVE_RULES_KEY, mergeModRules(current, parsed.data));
        },
        appendLog: (t) => this.adapter.appendLog?.(String(t ?? '')),
        getLogs: () => this.adapter.getLogs?.() ?? [],
        toast: (msg, tone) => this.adapter.toast?.(String(msg ?? ''), tone ?? 'info'),
        autoSave: () => this.adapter.autoSave?.(),
        teleport: (sid, opts) => this.adapter.teleport?.(String(sid), opts && typeof opts === 'object' ? opts : undefined),
        getPlayerPos: () => this.adapter.getPlayerPos?.() ?? null,
        getWorldBoat: () => this.adapter.getWorldBoat?.() ?? null,
        setWorldBoat: (patch) =>
          this.adapter.setWorldBoat?.(patch && typeof patch === 'object' ? patch : null),
        setPartyOrder: (ids) =>
          Array.isArray(ids) ? (this.adapter.setPartyOrder?.(ids.map((x) => String(x))) ?? false) : false,
        setSceneObjectVisible: (objPath, visible, sceneId) => {
          const p = String(objPath ?? '').trim();
          if (!p) return;
          this.adapter.setSceneObjectVisible?.(
            p,
            Boolean(visible),
            sceneId !== undefined ? String(sceneId) : undefined
          );
        },
        startNpcBehavior: (npcId) => {
          const id = String(npcId ?? '').trim();
          if (id) this.adapter.startNpcBehavior?.(id);
        },
        stopNpcBehavior: (npcId) => {
          const id = String(npcId ?? '').trim();
          if (id) this.adapter.stopNpcBehavior?.(id);
        },
        moveNpcTo: (npcId, pos, opts) => {
          const id = String(npcId ?? '').trim();
          if (!id || !pos || typeof pos !== 'object') return;
          this.adapter.moveNpcTo?.(id, { x: Number(pos.x) || 0, y: Number(pos.y) || 0, z: Number(pos.z) || 0 }, opts);
        },
      },
      battle: {
        isActive: () => {
          const live = getLiveBattle();
          return live ? live.status === 'ongoing' : (this.adapter.isInBattle?.() ?? false);
        },
        isAutoBattle: () => this.adapter.isAutoBattle?.() ?? false,
        getUnits: () => getLiveBattle()?.units ?? this.adapter.getBattleUnits?.() ?? [],
        getUnit: (uid) => {
          const id = String(uid);
          return getLiveBattle() ? findLiveUnit(id) : this.adapter.getBattleUnit?.(id);
        },
        getUnitByRole: (rid) => {
          const id = String(rid);
          const live = getLiveBattle();
          return live
            ? live.units.find((u) => u.role.characterId === id)
            : this.adapter.getBattleUnitByRole?.(id);
        },
        getBuff: (uid, bid) => {
          const u = findLiveUnit(String(uid));
          return u ? (u.buffs?.[String(bid)] ?? 0) : (this.adapter.getUnitBuff?.(String(uid), String(bid)) ?? 0);
        },
        setBuff: (uid, bid, stacks) => {
          const u = findLiveUnit(String(uid));
          const val = Number(stacks) || 0;
          return u ? setUnitBuffValue(u, String(bid), val) : (this.adapter.setUnitBuff?.(String(uid), String(bid), val) ?? 0);
        },
        addBuff: (uid, bid, delta) => {
          const u = findLiveUnit(String(uid));
          const d = Number(delta) || 0;
          return u
            ? setUnitBuffValue(u, String(bid), (u.buffs?.[String(bid)] ?? 0) + d)
            : (this.adapter.addUnitBuff?.(String(uid), String(bid), d) ?? 0);
        },
        removeBuff: (uid, bid) => {
          const u = findLiveUnit(String(uid));
          if (u?.buffs) {
            delete u.buffs[String(bid)];
            pruneBuffTurns(u);
          } else this.adapter.removeUnitBuff?.(String(uid), String(bid));
        },
        clearBuffs: (uid, prefix) => {
          const u = findLiveUnit(String(uid));
          if (u?.buffs) {
            if (!prefix) u.buffs = {};
            else for (const k of Object.keys(u.buffs)) if (k.startsWith(prefix)) delete u.buffs[k];
            pruneBuffTurns(u);
          } else {
            this.adapter.clearUnitBuffs?.(String(uid), prefix);
          }
        },
        getBuffs: (uid) => {
          const u = findLiveUnit(String(uid));
          return u ? { ...(u.buffs ?? {}) } : (this.adapter.getUnitBuffs?.(String(uid)) ?? {});
        },
        applyBuff: (uid, bid, opts) => {
          const u = findLiveUnit(String(uid));
          if (u) return applyBuffToBearer(u, String(bid), opts ?? {});
          return this.adapter.editBattleUnit?.(String(uid), (x) => applyBuffToBearer(x, String(bid), opts ?? {})) ?? 0;
        },
        getBuffTurns: (uid, bid) => {
          const u = findLiveUnit(String(uid)) ?? this.adapter.getBattleUnit?.(String(uid));
          return u?.buffTurns?.[String(bid)];
        },
        setBuffTurns: (uid, bid, turns) => {
          const u = findLiveUnit(String(uid));
          if (u) setBuffTurnsOn(u, String(bid), turns);
          else this.adapter.editBattleUnit?.(String(uid), (x) => setBuffTurnsOn(x, String(bid), turns));
        },
        listBuffs: (uid) => {
          const u = findLiveUnit(String(uid)) ?? this.adapter.getBattleUnit?.(String(uid));
          return u ? listBuffBadges(u) : [];
        },
        getBuffDef: (bid) => getBuffDef(String(bid)),
        getBuffDefs: () => listBuffDefs(),
        getTag: <T = unknown>(uid: string, key: string) => {
          const u = findLiveUnit(String(uid));
          return (u ? u.tags?.[String(key)] : this.adapter.getUnitTag?.(String(uid), String(key))) as T | undefined;
        },
        setTag: (uid, key, val) => {
          const u = findLiveUnit(String(uid));
          if (u) {
            u.tags ??= {};
            if (val === undefined || val === null) delete u.tags[String(key)];
            else u.tags[String(key)] = val;
          } else {
            this.adapter.setUnitTag?.(String(uid), String(key), val);
          }
        },
        queueExtraTurn: (uid) => {
          const live = getLiveBattle();
          if (!live) return this.adapter.queueExtraTurn?.(String(uid)) ?? false;
          const target = live.units.find((u) => u.unitId === String(uid) && u.alive);
          if (!target) return false;
          live.extraTurnQueue = [...(live.extraTurnQueue ?? []), target.unitId];
          return true;
        },
        spawnUnit: (opts) => {
          const live = getLiveBattle();
          const clean = { ...(opts ?? {}) };
          if (clean.characterId !== undefined) clean.characterId = String(clean.characterId);
          return live
            ? battleModule.spawnBattleUnitInState(this.adapter.getMod(), live, clean)
            : (this.adapter.spawnBattleUnit?.(clean) ?? null);
        },
        setUnitTeam: (uid, team) => {
          const live = getLiveBattle();
          const side = team === 'enemy' ? 'enemy' : 'player';
          return live
            ? battleModule.setBattleUnitTeam(live, String(uid), side)
            : (this.adapter.setUnitTeam?.(String(uid), side) ?? false);
        },
        getSpeed: () => this.adapter.getBattleSpeed?.() ?? 1,
        setSpeed: (scale) => this.adapter.setBattleSpeed?.(battleModule.clampBattleSpeed(scale)),
        setSpeedSteps: (steps) =>
          this.adapter.setBattleSpeedSteps?.(
            Array.isArray(steps) && steps.length > 0 ? steps.map((x) => battleModule.clampBattleSpeed(x)) : null
          ),
        addPopup: (col, row, text, tone) => {
          const live = getLiveBattle();
          if (live) {
            live.lastPopups.push({
              id: `ext_${Date.now()}_${live.lastPopups.length}`,
              col: Math.trunc(Number(col) || 0),
              row: Math.trunc(Number(row) || 0),
              text: String(text ?? ''),
              tone: tone ?? 'info',
            });
          } else {
            this.adapter.addBattlePopup?.(col, row, text, tone);
          }
        },
        addLog: (text) => {
          const live = getLiveBattle();
          if (live) live.logs.push(String(text ?? ''));
          else this.adapter.addBattleLog?.(text);
        },
        updateUnit: (uid, patch) => {
          const live = getLiveBattle();
          if (!live) return this.adapter.updateBattleUnit?.(String(uid), patch ?? {}) ?? false;
          const unit = findLiveUnit(String(uid));
          if (!unit) return false;
          battleModule.applyBattleUnitPatch(unit, patch ?? {});
          return true;
        },
        setAmbientVfx: (ids) => {
          const list = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x).map(String) : [];
          const live = getLiveBattle();
          if (live) live.ambientVfx = list;
          else this.adapter.setBattleAmbientVfx?.(list);
        },
        setVfxEnabled: (enabled) => this.adapter.setBattleVfxEnabled?.(Boolean(enabled)),
        isVfxEnabled: () => this.adapter.isBattleVfxEnabled?.() ?? true,
        inspectUnit: (unitId) =>
          this.adapter.inspectBattleUnit?.(unitId == null ? null : String(unitId)) ?? false,
        query: this.createBattleQuery(() => getLiveBattle() ?? this.adapter.getBattleState?.() ?? null),
      },
      data: {
        get meta() { return getAdapter().getMod().meta; },
        characters: makeLazyDataProxy(() => this.adapter.getMod().characters),
        skills: makeLazyDataProxy(() => this.adapter.getMod().skills),
        items: makeLazyDataProxy(() => this.adapter.getMod().items),
        scenes: makeLazyDataProxy(() => this.adapter.getMod().scenes),
        battles: makeLazyDataProxy(() => this.adapter.getMod().battles),
        shops: makeLazyDataProxy(() => this.adapter.getMod().shops),
        tables: new Proxy(
          {} as Record<string, Readonly<Record<string, CustomTableRow | undefined>> | undefined>,
          {
            get: (_target, prop) => {
              if (typeof prop !== 'string') return undefined;
              const exists = (this.adapter.getMod().customTables ?? []).some((t) => t.id === prop);
              if (!exists) return undefined;
              return makeLazyDataProxy(
                () =>
                  (this.adapter.getMod().customTables ?? []).find((t) => t.id === prop)?.rows ?? []
              );
            },
            ownKeys: () => (this.adapter.getMod().customTables ?? []).map((t) => t.id),
            getOwnPropertyDescriptor: (_target, prop) => {
              if (typeof prop !== 'string') return undefined;
              const exists = (this.adapter.getMod().customTables ?? []).some((t) => t.id === prop);
              if (!exists) return undefined;
              return {
                enumerable: true,
                configurable: true,
                value: makeLazyDataProxy(
                  () =>
                    (this.adapter.getMod().customTables ?? []).find((t) => t.id === prop)?.rows ?? []
                ),
              };
            },
          }
        ),
        table: <T extends CustomTableRow = CustomTableRow>(tableId: string) => {
          const id = String(tableId);
          const findTable = (): CustomTableDef | undefined =>
            (this.adapter.getMod().customTables ?? []).find((t) => t.id === id);
          return {
            get id() { return id; },
            get name() { return findTable()?.name ?? id; },
            get exists() { return Boolean(findTable()); },
            all: () => ((findTable()?.rows ?? []) as unknown as ReadonlyArray<T>),
            get: (rowId: string) =>
              (findTable()?.rows ?? []).find((r) => r.id === String(rowId)) as T | undefined,
            ids: () => (findTable()?.rows ?? []).map((r) => r.id),
            find: (predicate: (row: T) => boolean) =>
              ((findTable()?.rows ?? []) as unknown as T[]).find(predicate),
            filter: (predicate: (row: T) => boolean) =>
              ((findTable()?.rows ?? []) as unknown as T[]).filter(predicate),
            schema: () => findTable(),
          };
        },
        listTables: () => (this.adapter.getMod().customTables ?? []).map((t) => t.id),
        listIds: (kind) => (this.adapter.getMod()[kind] ?? []).map((x) => x.id),
      },
      storage: {
        get: <T = unknown>(k: string) => this.adapter.storageGet?.(String(k)) as T | undefined,
        set: (k, v) => this.adapter.storageSet?.(String(k), v),
        remove: (k) => this.adapter.storageRemove?.(String(k)),
        keys: () => this.adapter.storageKeys?.() ?? [],
        clear: () => this.adapter.storageClear?.(),
      },
      ui: {
        openPanel: (panelId, params) =>
          Promise.resolve(this.adapter.openCustomPanel?.(String(panelId), params)),
        closePanel: (panelId, result) =>
          this.adapter.closeCustomPanel?.(panelId === undefined || panelId === null ? undefined : String(panelId), result),
        refreshPanel: () => this.adapter.refreshCustomPanel?.(),
        getOpenPanelId: () => this.adapter.getOpenCustomPanelId?.() ?? null,
        panel: (panelId, render, opts) =>
          sdk.hook(
            'ui.renderCustomPanel',
            (ctx, next) => (ctx.panelId === panelId ? render(ctx, sdk) : next(ctx)),
            opts
          ),
        registerHotkey: (spec) => {
          const clean = sanitizeHotkeySpec(spec);
          if (!clean) {
            this.pushLog('warn', t('快捷键注册无效：需要 id、key 和 actionApi'));
            return false;
          }
          this.registeredHotkeys.set(clean.id, clean);
          return true;
        },
        unregisterHotkey: (id) => this.registeredHotkeys.delete(String(id)),
        openShop: async (shopId) => {
          await this.adapter.openShop?.(String(shopId));
        },
        openBag: (opts) => this.adapter.openBag?.(opts && typeof opts === 'object' ? opts : undefined),
        runEvent: async (eventId, opts) =>
          (await this.adapter.runEvent?.(String(eventId), opts && typeof opts === 'object' ? opts : undefined)) ?? false,
        copyText: async (text) => (await this.adapter.copyText?.(String(text ?? ''))) ?? false,
        openExternalUrl: async (rawUrl) => {
          const url = String(rawUrl ?? '').trim();
          if (!/^https?:\/\//i.test(url)) return false;
          if (!isModNetUrlAllowed(url, this.adapter.getMod().network?.allow)) {
            this.pushLog('warn', `openExternalUrl blocked (not in network.allow): ${url}`);
            return false;
          }
          return (await this.adapter.openExternalUrl?.(url)) ?? false;
        },
      },
      media: {
        playVideo: async (path, opts) => {
          const src = String(path ?? '').trim();
          if (!src || !this.adapter.playVideo) return 'error';
          try {
            return await this.adapter.playVideo(src, opts);
          } catch {
            return 'error';
          }
        },
      },
      mediaPacks: {
        list: async () => (await this.adapter.mediaPackList?.()) ?? [],
        has: async (packId) => (await this.adapter.mediaPackHas?.(String(packId ?? ''))) ?? false,
        listFiles: async (packId) => (await this.adapter.mediaPackListFiles?.(String(packId ?? ''))) ?? [],
        importPack: async (packId, opts) =>
          (await this.adapter.mediaPackImport?.(String(packId ?? ''), opts)) ?? {
            ok: false,
            error: '当前运行环境不支持导入数据包',
          },
        removePack: async (packId) => (await this.adapter.mediaPackRemove?.(String(packId ?? ''))) ?? false,
        uri: (packId, relPath) => {
          const cleanPack = String(packId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
          const cleanRel = String(relPath ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
          return `pack://${cleanPack}/${cleanRel}`;
        },
      },
      net: {
        request: (req) =>
          performModNetRequest(
            req && typeof req === 'object' ? req : { url: String(req ?? '') },
            this.adapter.getMod().network?.allow,
            this.adapter.netFetch ?? globalThis.fetch?.bind(globalThis)
          ),
        allowed: () => [...(this.adapter.getMod().network?.allow ?? [])],
        steam: !lobbyScope || !this.adapter.steamLobbyTransport ? undefined : {
          available: () => !this.disposed && !!this.adapter.steamLobbyTransport?.available(),
          request: async (path, method, body) => {
            if (this.disposed) return null;
            if (typeof path !== 'string' || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) {
              throw new Error('invalid-steam-request');
            }
            const payload = body == null ? {} : JSON.parse(JSON.stringify(body));
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('invalid-steam-request');
            if (payload.scope !== undefined && payload.scope !== lobbyScope) throw new Error('steam-scope-mismatch');
            payload.scope = lobbyScope;
            if (path === 'authenticate') {
              const endpoint = payload.endpoint;
              if (typeof endpoint !== 'string' || !isModNetUrlAllowed(endpoint, this.adapter.getMod().network?.allow)) {
                throw new Error('steam-endpoint-not-allowed');
              }
            }
            return this.adapter.steamLobbyTransport!.request(path, method, payload);
          },
        },
      },
      game: {
        isActive: () => !this.disposed,
        delay: (ms) => new Promise<void>((resolve) => {
          if (this.disposed) return;
          const timer = setTimeout(() => {
            this.pendingDelays.delete(timer);
            if (!this.disposed) resolve();
          }, Math.min(60_000, Math.max(0, Number(ms) || 0)));
          this.pendingDelays.add(timer);
        }),
        startNewGame: (opts) => this.adapter.startNewGame?.(opts) ?? false,
        getSaveSlotIds: () => this.adapter.getSaveSlotIds?.() ?? [],
        getLaunchInfo: () =>
          this.adapter.getLaunchInfo?.() ?? { fromEditor: false, sourceKind: 'unknown', isLocal: false },
        setSceneWeather: (weather) => this.adapter.setSceneWeather?.(sanitizeSceneWeather(weather)),
        getSceneWeather: () =>
          (this.adapter.getSceneWeather?.() as import('../../sdk').SceneWeatherOptions | null) ?? null,
        getSetting: <T extends ModSettingValue = ModSettingValue>(id: string) => {
          const key = String(id);
          const stored = this.adapter.storageGet?.(modSettingStorageKey(key));
          const entry = this.getSettingEntries().find((e) => e.id === key);
          if (!entry) return stored as T | undefined;
          return resolveModSettingValue(entry, stored) as T;
        },
        setSetting: (id, value) => this.applySettingChange(String(id), value),
      },
      audio: {
        playClip: (path, opts) => this.adapter.playAudioClip?.(String(path ?? ''), opts),
        playSfx: (kind) => this.adapter.playAudioSfx?.(String(kind ?? 'click')),
        playWave: (waveId) => this.adapter.playAudioWave?.(Math.trunc(Number(waveId) || 0)),
        playBgm: (track) => this.adapter.playAudioBgm?.(String(track ?? '')),
        playSynth: (steps, volume) => {
          if (Array.isArray(steps) && steps.length > 0) {
            this.adapter.playAudioSynth?.(steps, volume);
          }
        },
        playVoice: (path, opts) => this.adapter.playAudioVoice?.(String(path ?? ''), opts),
        stopVoice: () => this.adapter.stopAudioVoice?.(),
        playAmbient: (path, opts) => this.adapter.playAudioAmbient?.(String(path ?? ''), opts),
        stopAmbient: (channel) => this.adapter.stopAudioAmbient?.(channel !== undefined ? String(channel) : undefined),
      },
      i18n: {
        getLocale: () => getLocale(),
        t: (key, params) => {
          const locale = getLocale();
          const modLocales = this.adapter.getMod().locales;
          const modHit =
            modLocales?.[locale]?.[key] ??
            (locale !== 'en' ? modLocales?.en?.[key] : undefined) ??
            modLocales?.['zh-CN']?.[key];
          if (modHit !== undefined) {
            return interpolate(modHit, params);
          }
          return tMod(key, params);
        },
      },
      shared: this.shared,
      engine: this.engineGranted ? this.createEngineSdk() : undefined,
      log: (msg) => this.pushLog('info', String(msg ?? '')),
      warn: (msg) => this.pushLog('warn', String(msg ?? '')),
    };
    return sdk;
  }

  private compileModule(scriptKey: string): CompiledModuleFn {
    const cached = this.compiledCache.get(scriptKey);
    if (cached) return cached;

    const source = this.scripts[scriptKey];
    if (typeof source !== 'string') throw new Error(t('TS 模块不存在: scripts/{scriptKey}.ts', { scriptKey }));

    const transformed = transform(source, {
      transforms: ['typescript', 'imports'],
      disableESTransforms: true,
      filePath: `scripts/${scriptKey}.ts`,
    }).code;

    const factory = new Function(
      'require',
      'exports',
      'module',
      'jyx3',
      ...SHADOWED_GLOBALS,
      `"use strict";\n${transformed}\n//# sourceURL=jyx3-mod:///scripts/${scriptKey}.ts`
    ) as (
      req: (id: string) => unknown,
      exp: Record<string, unknown>,
      mod: { exports: unknown },
      sdk: Jyx3Sdk
    ) => void;

    const wrapped: CompiledModuleFn = (req, exp, mod) => factory(req, exp, mod, this.sdk);
    this.compiledCache.set(scriptKey, wrapped);
    return wrapped;
  }

  loadModule(scriptKey: string): Record<string, unknown> {
    const norm = normalizeScriptKey(scriptKey);
    const existing = this.moduleCache.get(norm);
    if (existing) return existing.exports as Record<string, unknown>;

    const modRecord: { exports: unknown } = { exports: {} };
    this.moduleCache.set(norm, modRecord);

    const localRequire = (specifier: string): unknown => {
      if (specifier === 'jyx3' || specifier === '@jyx3/sdk') return this.sdkModuleExports;
      const targetKey = resolveVirtualImportPath(norm, specifier, this.scripts);
      if (!targetKey) throw new Error(t('模块 "{specifier}" 未找到（引用自 scripts/{norm}.ts）', { specifier, norm }));
      return this.loadModule(targetKey);
    };

    const prevKey = this.loadingScriptKey;
    this.loadingScriptKey = norm;
    try {
      this.compileModule(norm)(localRequire, modRecord.exports as Record<string, unknown>, modRecord);
      return modRecord.exports as Record<string, unknown>;
    } catch (err) {
      this.moduleCache.delete(norm);
      throw err;
    } finally {
      this.loadingScriptKey = prevKey;
    }
  }

  hasHook(hookName: string): boolean {
    if (this.disposed) return false;
    const list = this.hooksByName.get(hookName);
    return Boolean(list && list.length > 0);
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
    if (this.disposed) return defaultImpl(ctx);
    const list = this.hooksByName.get(hookName);
    if (!list || list.length === 0) return defaultImpl(ctx);

    const dispatch = (index: number, currentCtx: TCtx): TRes => {
      if (index >= list.length) return defaultImpl(currentCtx);
      const entry = list[index];
      try {
        return entry.handler(currentCtx, (nextCtx) =>
          dispatch(index + 1, (nextCtx ?? currentCtx) as TCtx)
        ) as TRes;
      } catch (err) {
        this.pushLog(
          'error',
          t('Hook "{hookName}" ({id}) 执行异常，已回退默认逻辑: {message}', { hookName, id: entry.id, message: err instanceof Error ? err.message : String(err) }),
          entry.scriptKey
        );
        return dispatch(index + 1, currentCtx);
      }
    };
    return dispatch(0, ctx);
  }

  emitHookSync<TCtx extends Record<string, unknown>>(hookName: string, ctx: TCtx): void {
    if (this.disposed) return;
    const list = this.hooksByName.get(hookName);
    if (!list || list.length === 0) return;
    for (const entry of list) {
      try {
        entry.handler(ctx, () => undefined);
      } catch (err) {
        this.pushLog(
          'error',
          t('事件监听 "{hookName}" ({id}) 执行异常: {message}', { hookName, id: entry.id, message: err instanceof Error ? err.message : String(err) }),
          entry.scriptKey
        );
      }
    }
  }

  /** The `ctx` story scripts receive, wired to this MOD's bridge hooks and APIs. */
  createStory(bridgeHost: StoryBridgeHost): StoryContext {
    return createStoryContext(bridgeHost, {
      hasHook: (h) => this.hasHook(h),
      invokeHookSync: (h, c, def) => this.invokeHookSync(h, c, def),
      callCustomApi: (name, args) => this.callCustomApi(name, args),
    });
  }

  async runEventScript(
    triggerOrScriptKey: string,
    bridgeHost: StoryBridgeHost,
    explicitExportName?: string
  ): Promise<void> {
    if (this.disposed) return;
    const parsed = parseEventTriggerRef(triggerOrScriptKey, this.scripts);
    if (parsed.kind === 'disabled') return;
    if (parsed.kind === 'api' && parsed.apiName) {
      await this.callCustomApi(parsed.apiName, []);
      return;
    }

    const scriptKey = parsed.scriptKey ?? normalizeScriptKey(triggerOrScriptKey);
    const exportName = explicitExportName ?? parsed.exportName;
    if (typeof this.scripts[scriptKey] !== 'string') {
      throw new Error(t('剧情脚本不存在: scripts/{scriptKey}.ts（触发引用: {triggerOrScriptKey}）', { scriptKey, triggerOrScriptKey }));
    }

    const modExports = this.loadModule(scriptKey);
    const storyCtx = this.createStory(bridgeHost);

    let handler: ((ctx: typeof storyCtx) => unknown) | undefined;
    if (exportName) {
      const direct = modExports[exportName];
      if (typeof direct === 'function') {
        handler = direct as (ctx: typeof storyCtx) => unknown;
      } else {
        const lower = exportName.toLowerCase();
        const found = Object.entries(modExports).find(([k, v]) => k.toLowerCase() === lower && typeof v === 'function');
        handler = found?.[1] as ((ctx: typeof storyCtx) => unknown) | undefined;
      }
      if (!handler) throw new Error(t('脚本 scripts/{scriptKey}.ts 未导出函数 "{exportName}"', { scriptKey, exportName }));
    } else {
      for (const fallback of ['run', 'default', 'Start', 'start'] as const) {
        if (typeof modExports[fallback] === 'function') {
          handler = modExports[fallback] as (ctx: typeof storyCtx) => unknown;
          break;
        }
      }
    }
    if (handler) await handler(storyCtx);
  }

  async callCustomApi(name: string, args: unknown[] = []): Promise<unknown> {
    if (this.disposed) return undefined;
    const entry = this.registeredApis.get(name);
    if (!entry) throw new Error(t('自定义 API "{name}" 未注册', { name }));
    return await entry.fn(...args);
  }

  async runConsoleCommand(
    rawInput: string
  ): Promise<{ handled: boolean; message?: string; closeConsole?: boolean }> {
    if (this.disposed) return { handled: false };
    const trimmed = rawInput.trim();
    if (!trimmed) return { handled: false };
    const [cmdRaw, ...args] = trimmed.split(/\s+/);
    const cmd = cmdRaw.toLowerCase();

    const direct = this.registeredCommands.get(cmd);
    if (direct) {
      try {
        const out = await direct.handler(args, trimmed);
        if (typeof out === 'string') return { handled: true, message: out };
        if (out && typeof out === 'object') {
          return { handled: out.handled ?? true, message: out.message, closeConsole: out.closeConsole };
        }
        return { handled: true, message: t('已执行指令 {cmd}', { cmd }) };
      } catch (err) {
        return { handled: true, message: t('指令 {cmd} 执行出错: {message}', { cmd, message: err instanceof Error ? err.message : String(err) }) };
      }
    }

    return this.hasHook('console.onCommand')
      ? this.invokeHookSync('console.onCommand', { raw: trimmed, cmd, args }, () => ({ handled: false }))
      : { handled: false };
  }

  getBootedScripts(): string[] { return [...this.bootedScripts]; }
  isDisposed(): boolean { return this.disposed; }
  hasCustomApi(name: string): boolean { return this.registeredApis.has(name); }
  getLoadErrors(): ModExtensionLogEntry[] { return this.logs.filter((l) => l.level === 'error'); }
  getRegisteredHooks(): RegisteredHookSummary[] {
    const out: RegisteredHookSummary[] = [];
    for (const list of this.hooksByName.values()) {
      for (const h of list) out.push({ hookName: h.hookName, id: h.id, priority: h.priority, scriptKey: h.scriptKey });
    }
    return out;
  }
  getCustomApis(): CustomLuaApiMeta[] { return Array.from(this.registeredApis.values()).map((e) => ({ ...e.meta })); }
  /** Hotkeys registered with `sdk.ui.registerHotkey`, in registration order. */
  getHotkeys(): ModHotkeySpec[] { return Array.from(this.registeredHotkeys.values()).map((h) => ({ ...h })); }

  /** Valid entries returned by `ui.getSettingsExtra`. */
  getSettingEntries() {
    const entries = normalizeModSettingEntries(this.mod.settings ?? []);
    if (this.hasHook('ui.getSettingsExtra')) {
      try {
        // Script entries override the same declarative ID so advanced MODs can add
        // dynamic labels or choices while retaining editor-authored defaults.
        for (const entry of normalizeModSettingEntries(
          this.invokeHookSync('ui.getSettingsExtra', {}, () => [])
        )) {
          const index = entries.findIndex((item) => item.id === entry.id);
          if (index >= 0) entries[index] = entry;
          else entries.push(entry);
        }
      } catch {
        // Keep declarative settings available when a hook fails.
      }
    }
    return entries;
  }

  /** Saves a MOD settings value (`settings.<id>` in MOD storage) and fires `game.onSettingChange`. */
  applySettingChange(id: string, value: ModSettingValue): void {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return;
    this.adapter.storageSet?.(modSettingStorageKey(id), value);
    this.emitHookSync('game.onSettingChange', { id, value });
  }

  getConsoleCommands(): CustomConsoleCommandMeta[] {
    return Array.from(this.registeredCommands.values()).map((e) => ({ ...e.meta }));
  }
  getLogs(): ModExtensionLogEntry[] { return [...this.logs]; }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.pendingDelays) clearTimeout(timer);
    this.pendingDelays.clear();
    this.adapter.stopAudioAmbient?.();
    this.adapter.stopAudioVoice?.();
    this.releaseEngineResources();
    runtimesByOwner.delete(this.ownerId);
    if (runtimesByOwner.size === 0) setEngineOverrideErrorListener(null);
    this.compiledCache.clear();
    this.moduleCache.clear();
    this.hooksByName.clear();
    this.registeredApis.clear();
    this.registeredCommands.clear();
    this.registeredHotkeys.clear();
    this.battleStateStack.length = 0;
  }
}

export type { CoreHookName };
