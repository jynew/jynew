import type { CoreHookMap, CoreHookName } from './hooks';
import type { StoryContext } from './story';
import type {
  BattleDef,
  BattleUnit,
  CharacterDef,
  CombatPopup,
  CustomApiMeta,
  CustomConsoleCommandMeta,
  CustomPanelSpec,
  CustomTableDef,
  CustomTableRow,
  ItemDef,
  ModAudioClipOptions,
  ModAudioSynthStep,
  ModPackage,
  RoleInstance,
  SceneDef,
  ShopDef,
  SkillDef,
} from './types';

export * from './types';
export * from './hooks';
export * from './story';

export interface HookRegisterOptions {
  id?: string;
  priority?: number;
}

export interface Jyx3StateSdk {
  getSceneId: () => string;
  getSilver: () => number;
  setSilver: (amount: number) => void;
  getParty: () => RoleInstance[];
  getRole: (roleId: string | number) => RoleInstance | undefined;
  updateRole: (roleId: string | number, patch: Partial<RoleInstance>) => boolean;
  getInventory: () => Array<{ itemId: string; count: number }>;
  getItemCount: (itemId: string | number) => number;
  addItem: (itemId: string | number, count?: number, showHint?: boolean) => void;
  getFlag: (key: string) => string;
  setFlag: (key: string, val: string) => void;
  getFlagInt: (key: string) => number;
  setFlagInt: (key: string, val: number) => void;
  getModData: <T = unknown>(key: string) => T | undefined;
  setModData: (key: string, val: unknown) => void;
  appendLog: (text: string) => void;
  getLogs: () => string[];
  toast: (msg: string, tone?: 'info' | 'success' | 'warn') => void;
  autoSave: () => void;
  teleport: (sceneId: string | number) => void;
}

export interface Jyx3BattleSdk {
  isActive: () => boolean;
  getUnits: () => BattleUnit[];
  getUnit: (unitId: string) => BattleUnit | undefined;
  getUnitByRole: (roleId: string | number) => BattleUnit | undefined;
  getBuff: (unitId: string, buffId: string) => number;
  setBuff: (unitId: string, buffId: string, stacks: number) => number;
  addBuff: (unitId: string, buffId: string, delta: number) => number;
  removeBuff: (unitId: string, buffId: string) => void;
  clearBuffs: (unitId: string, prefix?: string) => void;
  getBuffs: (unitId: string) => Record<string, number>;
  getTag: <T = unknown>(unitId: string, key: string) => T | undefined;
  setTag: (unitId: string, key: string, val: unknown) => void;
  queueExtraTurn: (unitId: string) => boolean;
  spawnUnit: (opts: {
    characterId: string;
    team?: 'player' | 'enemy';
    col?: number;
    row?: number;
    hpRatio?: number;
    attrScale?: number;
    unitId?: string;
    name?: string;
  }) => BattleUnit | null;
  addPopup: (col: number, row: number, text: string, tone?: CombatPopup['tone']) => void;
  addLog: (text: string) => void;
}

export interface Jyx3CustomTableAccessor<T extends CustomTableRow = CustomTableRow> {
  readonly id: string;
  readonly name: string;
  readonly exists: boolean;
  all: () => ReadonlyArray<T>;
  get: (rowId: string) => T | undefined;
  ids: () => string[];
  find: (predicate: (row: T) => boolean) => T | undefined;
  filter: (predicate: (row: T) => boolean) => T[];
  schema: () => CustomTableDef | undefined;
}

export interface Jyx3DataSdk {
  readonly meta: ModPackage['meta'];
  readonly characters: Readonly<Record<string, CharacterDef | undefined>>;
  readonly skills: Readonly<Record<string, SkillDef | undefined>>;
  readonly items: Readonly<Record<string, ItemDef | undefined>>;
  readonly scenes: Readonly<Record<string, SceneDef | undefined>>;
  readonly battles: Readonly<Record<string, BattleDef | undefined>>;
  readonly shops: Readonly<Record<string, ShopDef | undefined>>;
  /** Dictionary access to user-defined custom data tables: `sdk.data.tables['tableId']?.['rowId']`. */
  readonly tables: Readonly<
    Record<string, Readonly<Record<string, CustomTableRow | undefined>> | undefined>
  >;
  /** Typed helper accessor for a user-defined custom table: `sdk.data.table<MyRow>('tableId').all()`. */
  table: <T extends CustomTableRow = CustomTableRow>(tableId: string) => Jyx3CustomTableAccessor<T>;
  /** Lists all user-defined custom table IDs in the active MOD. */
  listTables: () => string[];
  listIds: (kind: 'characters' | 'skills' | 'items' | 'scenes' | 'battles' | 'shops') => string[];
}

export interface Jyx3StorageSdk {
  get: <T = unknown>(key: string) => T | undefined;
  set: (key: string, val: unknown) => void;
  remove: (key: string) => void;
  keys: () => string[];
  clear: () => void;
}

export interface Jyx3UiSdk {
  openPanel: (panelId: string, params?: Record<string, unknown>) => void;
  closePanel: (panelId?: string) => void;
  refreshPanel: () => void;
  getOpenPanelId: () => string | null;
  panel: (
    panelId: string,
    render: (
      ctx: CoreHookMap['ui.renderCustomPanel']['ctx'],
      sdk: Jyx3Sdk
    ) => CustomPanelSpec | undefined,
    opts?: HookRegisterOptions
  ) => string;
}

export interface Jyx3AudioSdk {
  /** Play a MOD-local audio file (`assets/audio/xxx.wav|mp3|ogg`), URL, or fallback synth cue. */
  playClip: (path: string, opts?: ModAudioClipOptions) => void;
  /** Play a built-in semantic SFX (`click`, `slash`, `palm`, `heal`, `poison`, `chest`, `levelup`, `victory`, `defeat`). */
  playSfx: (kind: string) => void;
  /** Play a classic numeric wave SFX (`0..200`). */
  playWave: (waveId: number) => void;
  /** Switch or play BGM (numeric ID, semantic track, or MOD-local `assets/audio/...`). */
  playBgm: (track: string) => void;
  /** Synthesize a custom declarative WebAudio tone/noise sequence (respects global SFX volume & mute). */
  playSynth: (steps: ModAudioSynthStep[], volume?: number) => void;
}

export interface Jyx3ApiRegistrySdk {
  register: <TArgs extends unknown[] = unknown[], TResult = unknown>(
    name: string,
    fn: (...args: TArgs) => TResult,
    meta?: string | Omit<CustomApiMeta, 'name'>
  ) => void;
  unregister: (name: string) => void;
  has: (name: string) => boolean;
  list: () => CustomApiMeta[];
  call: <T = unknown>(name: string, ...args: unknown[]) => Promise<T>;
}

export interface Jyx3I18nSdk {
  /** Returns the currently active engine locale ID (`'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko'`). */
  getLocale: () => string;
  /** Translates a key using the active MOD's `locales` dictionary (falling back to engine i18n and `{param}` interpolation). */
  t: (
    key: string,
    params?: Record<string, string | number | boolean | null | undefined>
  ) => string;
}

export interface Jyx3ConsoleSdk {
  register: (
    name: string,
    handler: (
      args: string[],
      raw: string
    ) =>
      | string
      | { handled?: boolean; message?: string; closeConsole?: boolean }
      | void
      | Promise<string | { handled?: boolean; message?: string; closeConsole?: boolean } | void>,
    meta?: string | Omit<CustomConsoleCommandMeta, 'name'>
  ) => void;
}

/**
 * Names of core functions an engine-level MOD may replace with `jyx3.engine.override`.
 * @unstable Follows `jyx3.engine.apiVersion`, not the regular SDK; see ENGINE_MOD_PERMISSION_DESIGN.md §7.
 */
export type Jyx3EngineOverrideName =
  | 'battle.createBattleState'
  | 'battle.buildTurnOrder'
  | 'battle.advanceTurn'
  | 'battle.getReachableCells'
  | 'battle.findPath'
  | 'battle.getAffectedCells'
  | 'battle.estimateSkillDamage'
  | 'battle.executeSkill'
  | 'battle.evaluateBattleStatus'
  | 'battle.computeBestAIAction'
  | 'battle.applyBattleVictoryRewards'
  | 'rpg.expNeededForLevel'
  | 'rpg.limitRoleAttrs'
  | 'rpg.getEffectiveStats'
  | 'rpg.applyExpAndLevelUp'
  | 'rpg.canUseItem'
  | 'rpg.useItemOnRole'
  | 'rpg.restParty'
  | 'events.executeNode'
  | 'events.parseTriggerRef'
  | 'save.transformForWrite'
  | 'save.transformOnLoad';

/** Minimal Zustand-style store handle. @unstable */
export interface Jyx3EngineStoreHandle {
  getState: () => Record<string, unknown>;
  setState: (partial: Record<string, unknown>) => void;
  /** Returns an unsubscribe function; all subscriptions are removed when the MOD unloads. */
  subscribe: (listener: (state: Record<string, unknown>, prev: Record<string, unknown>) => void) => () => void;
}

/** Per-MOD private file storage (IndexedDB on every platform, 20 MB quota). @unstable */
export interface Jyx3EngineFs {
  readText: (path: string) => Promise<string | null>;
  writeText: (path: string, text: string) => Promise<void>;
  list: (prefix?: string) => Promise<string[]>;
  remove: (path: string) => Promise<boolean>;
}

/**
 * Engine-level access, present only when the MOD declares `meta.permissions: ["engine"]`
 * and the player granted it. Everything here may change between engine API major versions.
 * @unstable
 */
export interface Jyx3EngineSdk {
  /** Version of the override API (`meta.engineApi` must accept it). */
  readonly apiVersion: string;
  /**
   * Replaces a core function. `fn` receives the original arguments and `next`, which runs the
   * built-in implementation (or an earlier override). Throwing falls back to `next`; 20
   * consecutive throws remove the override. Returns a function that removes it.
   */
  override: (
    name: Jyx3EngineOverrideName,
    fn: (args: any[], next: (...args: any[]) => any) => any
  ) => () => boolean;
  /** Names accepted by `override`. */
  listOverridable: () => string[];
  /** Read-only built-in modules: `battle`, `rpg`, `events`, `schema`, `i18n`. */
  readonly modules: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Live game state store (editor stores are not exposed). */
  readonly stores: { readonly game: Jyx3EngineStoreHandle };
  /** The in-game 3D renderer. `current()` is null outside gameplay. */
  readonly renderer: {
    current: () => unknown | null;
    /** The engine's own `three` module, so objects stay compatible. */
    readonly three: unknown;
    /** Per-frame callback (delta in ms); removed automatically when the MOD unloads. */
    onFrame: (cb: (deltaMs: number) => void) => () => void;
  };
  /** Real host globals (`window`, `document`, `globalThis`, `fetch`, ...). Native IPC is not included. */
  readonly host: Readonly<Record<string, unknown>>;
  readonly fs: Jyx3EngineFs;
}

/**
 * Primary runtime SDK imported via `import { jyx3 } from 'jyx3'` (or passed to `defineMod`).
 */
export interface Jyx3Sdk {
  hook: <K extends CoreHookName>(
    hookName: K,
    handler: (
      ctx: CoreHookMap[K]['ctx'],
      next: (ctx: CoreHookMap[K]['ctx']) => CoreHookMap[K]['res']
    ) => CoreHookMap[K]['res'],
    opts?: HookRegisterOptions
  ) => string;
  on: <K extends CoreHookName>(
    hookName: K,
    handler: (ctx: CoreHookMap[K]['ctx']) => void,
    opts?: HookRegisterOptions
  ) => string;
  unhook: (hookName: CoreHookName, id: string) => boolean;
  readonly api: Jyx3ApiRegistrySdk;
  readonly console: Jyx3ConsoleSdk;
  readonly state: Jyx3StateSdk;
  readonly battle: Jyx3BattleSdk;
  readonly data: Jyx3DataSdk;
  readonly storage: Jyx3StorageSdk;
  readonly ui: Jyx3UiSdk;
  readonly audio: Jyx3AudioSdk;
  readonly i18n: Jyx3I18nSdk;
  readonly shared: Record<string, unknown>;
  /** Engine-level access; `undefined` unless the `engine` permission was granted. @unstable */
  readonly engine?: Jyx3EngineSdk;
  log: (msg: string) => void;
  warn: (msg: string) => void;
}

export type ModSetupFn = (sdk: Jyx3Sdk) => void;

export interface ModEntryDefinition {
  name?: string;
  setup: ModSetupFn;
}

export function defineMod(setupOrDef: ModSetupFn | ModEntryDefinition): ModEntryDefinition {
  return typeof setupOrDef === 'function' ? { setup: setupOrDef } : setupOrDef;
}

export function defineRules(setup: ModSetupFn): ModSetupFn {
  return setup;
}

export function defineCustomPanel(
  panelId: string,
  render: (
    ctx: CoreHookMap['ui.renderCustomPanel']['ctx'],
    sdk: Jyx3Sdk
  ) => CustomPanelSpec | undefined,
  opts?: HookRegisterOptions
): ModSetupFn {
  return (sdk) => {
    sdk.ui.panel(panelId, render, opts);
  };
}

export type StoryEventHandler = (ctx: StoryContext) => void | Promise<void>;

export function defineEvent(handler: StoryEventHandler): StoryEventHandler {
  return handler;
}
