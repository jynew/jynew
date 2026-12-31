import type { CoreHookMap, CoreHookName, SupportEffect } from './hooks';
import type { StoryContext } from './story';
import type { ModOpenBagOptions, ModRunEventOptions, ModTeleportOptions, ModWorldBoatState } from '../core/extensions/coreHookTypes';
import type {
  BattleDef,
  BattleState,
  BattleUnitPatch,
  BattleUnit,
  CharacterDef,
  CombatPopup,
  GridCoord,
  CustomApiMeta,
  CustomConsoleCommandMeta,
  CustomPanelSpec,
  CustomTableDef,
  CustomTableRow,
  ItemDef,
  ModAudioClipOptions,
  ModAudioSynthStep,
  ModHotkeySpec,
  ModNetRequest,
  ModNetResponse,
  ModSettingValue,
  ModVideoOptions,
  ModVideoOutcome,
  StartNewGameOptions,
  ModPackage,
  ModRules,
  RoleInstance,
  SceneDef,
  ShopDef,
  SkillDef,
  SpawnBattleUnitOptions,
  ApplyBuffOptions,
  BuffBadge,
  BuffDef,
} from './types';

export * from './types';
export * from './hooks';
export * from './story';

export interface HookRegisterOptions {
  id?: string;
  priority?: number;
}

/** Engine limits currently in effect (see `ModRules`; every value resolved). */
export interface ResolvedModRules {
  maxSkillLevel: number;
  maxTeamSize: number;
  maxBattlePartySize: number;
  defaultMaxLevel: number;
  /** How many different skills a role may know. */
  maxSkillCount: number;
  attrCaps: Record<string, number>;
  /** Lower bound per attribute (`pinde` may be negative). */
  attrMins: Record<string, number>;
  /** Battle speed presets of the HUD speed button (`null` = default 1× / 2× / 3×). */
  battleSpeedSteps: number[] | null;
  /** Sex definitions configured for the MOD (default: 0 男 / 1 女 / 2 太监). */
  sexes: ReadonlyArray<{ id: number; name: string; kind?: 'male' | 'female' | 'eunuch' | 'other' }>;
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
  /** Engine limits in effect: the MOD's `rules` plus this save's overrides (classic values otherwise). */
  getRules: () => ResolvedModRules;
  /**
   * Overrides engine limits for this save (e.g. per difficulty): skill level, team / battle party
   * size, level and attribute caps. Merged over the MOD's `rules`; `attrCaps` merge per key.
   * Pass `null` to drop all overrides.
   */
  setRules: (patch: ModRules | null) => void;
  appendLog: (text: string) => void;
  getLogs: () => string[];
  toast: (msg: string, tone?: 'info' | 'success' | 'warn') => void;
  autoSave: () => void;
  /**
   * Moves the party to a scene, optionally to a named arrival point (`spawn`) or exact `pos`.
   * Fires `game.onBeforeTeleport` with `source` (default `'mod'`) and skips portal entry checks.
   */
  teleport: (sceneId: string | number, opts?: ModTeleportOptions) => void;
  /** Current player world position & facing in glTF coordinates (`x = -unityX`, `z = unityZ`), or `null` outside a game. */
  getPlayerPos: () => { x: number; y: number; z: number; rotY: number } | null;
  /** The saved world-map boat, or `null` when the scene's default boat spawn is used. */
  getWorldBoat: () => ModWorldBoatState | null;
  /**
   * Moves / boards the world-map boat (merged into the current state; `null` resets it to the
   * scene's default spawn). Takes effect the next time the world map loads (e.g. after `teleport`).
   */
  setWorldBoat: (patch: Partial<ModWorldBoatState> | null) => void;
  /**
   * Reorders the party: `ids` first in that order, then everyone else as before (V1 `ReSortTeam`).
   * Unknown ids are ignored; nobody joins or leaves. The protagonist may end up anywhere; the
   * world-map model and HUD leader still follow `protagonistId`. Returns false outside a game.
   */
  setPartyOrder: (ids: Array<string | number>) => boolean;
  /**
   * Shows or hides a named 3D node (and any NPCs bound to it) inside the given scene
   * (defaults to the current scene), persisted in save state (`sceneObjectStates`).
   */
  setSceneObjectVisible: (objPath: string, visible: boolean, sceneId?: string | number) => void;
  /** Starts an NPC's configured `behavior` script (`SceneNpc.behavior`) in the current scene. */
  startNpcBehavior: (npcId: string) => void;
  /** Stops an NPC's active behavior script and returns it to its idle animation. */
  stopNpcBehavior: (npcId: string) => void;
  /** Smoothly moves an NPC to a world position with optional turn angle, speed, and animations. */
  moveNpcTo: (
    npcId: string,
    pos: { x: number; y: number; z: number },
    opts?: { rotY?: number; speed?: number; moveAnimation?: string; arriveAnimation?: string }
  ) => void;
}

export interface Jyx3BattleSdk {
  isActive: () => boolean;
  /** Whether auto-battle mode is currently enabled. */
  isAutoBattle: () => boolean;
  getUnits: () => BattleUnit[];
  getUnit: (unitId: string) => BattleUnit | undefined;
  getUnitByRole: (roleId: string | number) => BattleUnit | undefined;
  getBuff: (unitId: string, buffId: string) => number;
  setBuff: (unitId: string, buffId: string, stacks: number) => number;
  addBuff: (unitId: string, buffId: string, delta: number) => number;
  removeBuff: (unitId: string, buffId: string) => void;
  clearBuffs: (unitId: string, prefix?: string) => void;
  getBuffs: (unitId: string) => Record<string, number>;
  /**
   * Applies a buff by its `data/buffs.json` definition: stacking rule, stack cap and duration (reset on
   * every application; `opts.turns` overrides it, 0 = until removed). Returns the stacks now held.
   * `setBuff` / `addBuff` change raw stacks and leave the countdown alone.
   */
  applyBuff: (unitId: string, buffId: string, opts?: ApplyBuffOptions) => number;
  /** Turns left of a buff with a duration; undefined when it has none. */
  getBuffTurns: (unitId: string, buffId: string) => number | undefined;
  /** Sets the turns left (0 / undefined = until removed). */
  setBuffTurns: (unitId: string, buffId: string, turns: number | undefined) => void;
  /** Buffs a unit holds as the HUD shows them (definition, stacks, turns left). */
  listBuffs: (unitId: string) => BuffBadge[];
  /** A buff definition from `data/buffs.json`. */
  getBuffDef: (buffId: string) => BuffDef | undefined;
  /** Every buff definition of the MOD. */
  getBuffDefs: () => BuffDef[];
  getTag: <T = unknown>(unitId: string, key: string) => T | undefined;
  setTag: (unitId: string, key: string, val: unknown) => void;
  queueExtraTurn: (unitId: string) => boolean;
  /**
   * Adds a unit to the live battle (acts at the end of the current round). Build it from
   * `characterId` or clone a unit on the field (`cloneOfUnitId`), then scale (`attrScale`) and
   * override (`role`). Placed at `col`/`row`, next to `nearUnitId`, or near the centre.
   */
  spawnUnit: (opts: SpawnBattleUnitOptions) => BattleUnit | null;
  /** Moves a unit to the other side (charm, defection). Returns `false` if it is not on the field. */
  setUnitTeam: (unitId: string, team: 'player' | 'enemy') => boolean;
  /** Battle speed scale (0.5–8; 1 = normal). A player setting, kept outside saves. */
  getSpeed: () => number;
  setSpeed: (scale: number) => void;
  /**
   * Speeds the HUD speed button cycles through (each 0.5–8, e.g. `[1, 2, 3, 5]`); `null` restores
   * the MOD's `rules.battleSpeedSteps` or the default 1× / 2× / 3×.
   */
  setSpeedSteps: (steps: number[] | null) => void;
  addPopup: (col: number, row: number, text: string, tone?: CombatPopup['tone']) => void;
  addLog: (text: string) => void;
  /**
   * Keeps these VFX prefabs looping over the whole battlefield (weather: rain, snow…) until the
   * battle ends or this is called again; `[]` / `null` stops them. Prefab ids come from the built-in
   * catalog or the MOD's own `assets/vfx/vfx-catalog.json`.
   */
  setAmbientVfx: (prefabIds: string[] | null) => void;
  /**
   * Changes a unit on the field: `role` fields (hp, tili, attack, skills…), `tags` to merge
   * (`null` removes one), `items` its own supply. Returns false when there is no such unit.
   */
  updateUnit: (unitId: string, patch: BattleUnitPatch) => boolean;
  /**
   * Turns skill / hit-cell VFX on or off for this MOD (e.g. a "battle effects" setting);
   * attack animations and damage popups always stay. Not saved: call it again on startup.
   */
  setVfxEnabled: (enabled: boolean) => void;
  isVfxEnabled: () => boolean;
  /**
   * Opens the battle inspect panel on a unit (its sheet comes from `ui.getBattleInspectExtra`);
   * `null` closes it. Returns false outside battle or for an unknown unit.
   */
  inspectUnit: (unitId: string | null) => boolean;
  /** Read-only tactical queries on the live battle (AI scripts, range checks). */
  query: Jyx3BattleQuerySdk;
}

/** Tactical queries over the live battle. Every result is a fresh copy; nothing changes the fight. */
export interface Jyx3BattleQuerySdk {
  getState: () => BattleState | null;
  getGrid: () => { cols: number; rows: number } | null;
  isCellBlocked: (cell: GridCoord) => boolean;
  getUnitAt: (cell: GridCoord) => BattleUnit | undefined;
  getMovePoints: (unitId: string) => number;
  getReachableCells: (unitId: string) => GridCoord[];
  /** Path from the unit's cell (or `from`) to `to`, both ends included; `null` when unreachable. */
  findPath: (unitId: string, to: GridCoord, from?: GridCoord) => GridCoord[] | null;
  /** Cells the unit can aim `skillId` at when standing on its cell (or `from`). */
  getCastableCells: (unitId: string, skillId: string, from?: GridCoord) => GridCoord[];
  /** Cells hit when the unit aims `skillId` at `targetPos` from its cell (or `from`). */
  getAffectedCells: (unitId: string, skillId: string, targetPos: GridCoord, from?: GridCoord) => GridCoord[];
  /** Expected damage of `skillId` on a target (runs `battle.calcSkillDamage` with `isEstimate: true`). */
  estimateDamage: (casterId: string, skillId: string, targetUnitId: string, from?: GridCoord) => number;
  /** Cells a heal / detox / poison / item action may target. */
  getActionTargetCells: (unitId: string, mode: 'use_poison' | 'heal' | 'depoison' | 'item', itemId?: string) => GridCoord[];
  getActionRange: (unitId: string, mode: 'heal' | 'depoison' | 'use_poison' | 'anqi') => number;
  /**
   * What a heal / detox / poison action by `unitId` would do to the target, as deltas
   * (`hp`, `hurt`, `poison`, `mp` of the target, `tili` the caster spends); `null` when it can't
   * be done (range, ability, stamina). Hooks see `isEstimate: true`.
   */
  estimateSupport: (
    unitId: string,
    mode: 'heal' | 'depoison' | 'use_poison',
    targetUnitId: string,
    from?: GridCoord
  ) => SupportEffect | null;
  /**
   * Same for using `itemId` (medicine, hidden weapon) on the target; the unit needs no copy of it.
   * `from`: as if the unit stood there (after moving).
   */
  estimateItem: (unitId: string, itemId: string, targetUnitId: string, from?: GridCoord) => SupportEffect | null;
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
  /**
   * Opens a custom panel. The promise settles when the panel closes, with the value passed to
   * `closePanel(panelId, result)` (`undefined` when the player dismissed it); ignore it if unused.
   */
  openPanel: (panelId: string, params?: Record<string, unknown>) => Promise<unknown>;
  /** Closes the open panel (or only `panelId`), handing `result` to whoever awaits `openPanel`. */
  closePanel: (panelId?: string, result?: unknown) => void;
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
  /**
   * Registers a keyboard shortcut calling `actionApi` (args: `actionArgs` or `[id]`) in the given
   * context(s) (default `'world'`). Players can rebind it under Settings → Key guide. Registering
   * the same `id` again replaces it. MOD hotkeys run before the engine's own keys.
   */
  registerHotkey: (spec: ModHotkeySpec) => boolean;
  unregisterHotkey: (id: string) => boolean;
  /**
   * Opens a shop; resolves when the player closes it. `shopId` may name no `mod.shops` entry —
   * then `ui.getShopConfig` (ctx `shopId`) supplies the whole stock.
   */
  openShop: (shopId: string | number) => Promise<void>;
  /** Opens the bag, optionally on a tab / sub-tab (`ui.getBagTabs`) with an item selected. */
  openBag: (opts?: ModOpenBagOptions) => void;
  /** Copies text to the system clipboard; resolves `false` when the platform refuses. */
  copyText: (text: string) => Promise<boolean>;
  /**
   * Opens an `http://` or `https://` URL in the user's browser. The URL must match a prefix
   * declared in `mod.manifest.json` → `network.allow`. Returns `false` if blocked or refused.
   */
  openExternalUrl: (url: string) => Promise<boolean>;
  /**
   * Runs a story event from non-story code (custom APIs, hooks' follow-ups, hotkeys), e.g.
   * `'lua:951'`, `'events/leave_hufei'`, a scene trigger id or `'api:Name'`. The event gets a full
   * story context (dialogue, choices, battles). Inside a custom API call it runs within that call;
   * resolves `true` once the event has finished, `false` (nothing started) when a story event is
   * already running — story code should call its own context instead.
   */
  runEvent: (eventId: string | number, opts?: ModRunEventOptions) => Promise<boolean>;
}

/** Media playback (`jyx3.media.*`). */
export interface Jyx3MediaSdk {
  /**
   * Plays a fullscreen video (MOD-local `assets/video/xxx.mp4|webm` or URL) and resolves when it
   * ends (`'ended'`), the player skips it (`'skipped'`, Esc / Space / Enter / click) or it fails
   * (`'error'`). The music pauses meanwhile unless `muteBgm: false`.
   */
  playVideo: (path: string, opts?: ModVideoOptions) => Promise<ModVideoOutcome>;
}

/**
 * HTTP for MOD scripts (`jyx3.net.*`). Only URLs under the prefixes listed in
 * `mod.manifest.json` → `network.allow` are reachable; the target server must allow CORS in the web
 * build. Never throws: failures come back as `{ ok: false, status: 0, error }`.
 */
export interface Jyx3NetSdk {
  request: (req: ModNetRequest) => Promise<ModNetResponse>;
  /** The declared `network.allow` prefixes. */
  allowed: () => string[];
  /** Available to MODs declaring network.steamLobby on a Steam build. Lobby scope is
   * fixed to `<MOD id>/<declared version>`. It remains native during disconnects. */
  steam?: {
    available: () => boolean;
    request: (path: string, method: 'GET' | 'POST', body?: unknown) => Promise<unknown | null>;
  };
}

/** Title-screen flow and MOD settings (`jyx3.game.*`). */
export interface Jyx3GameSdk {
  /** False once the owning script runtime has been disposed. Check before handling late network replies. */
  isActive: () => boolean;
  /** Non-blocking pause for polling and retry backoff. Unloading this runtime cancels pending delays. */
  delay: (ms: number) => Promise<void>;
  /**
   * Starts the new-game flow (naming, roll) as if "New game" was pressed, with `params` handed to
   * `game.beforeNewGame`, `rpg.onRollProtagonist`, `ui.getRollPanelExtra` and `game.onNewGame`.
   * Only works on the title screen (e.g. from a `ui.getTitleButtons` API); returns `false` elsewhere.
   */
  startNewGame: (opts?: StartNewGameOptions) => boolean;
  /** Current value of a `ui.getSettingsExtra` entry (stored value, else its default). */
  getSetting: <T extends ModSettingValue = ModSettingValue>(id: string) => T | undefined;
  /** Saves a settings entry value and fires `game.onSettingChange`. */
  setSetting: (id: string, value: ModSettingValue) => void;
  /**
   * Weather over exploration scenes (rain / snow / hail particles, fog, wind, grading), layered over
   * each scene's own atmosphere until replaced or cleared with `null`. Indoor areas stay dry; battle
   * stages are untouched (use `sdk.battle.setAmbientVfx`). Not saved: re-apply in `game.onLoad`.
   */
  setSceneWeather: (weather: SceneWeatherOptions | null) => void;
  /** The weather last set by this MOD, or `null`. */
  getSceneWeather: () => SceneWeatherOptions | null;
  /** Slot ids of this MOD's existing saves (e.g. `'slot_1'`, `'autosave'`). */
  getSaveSlotIds: () => string[];
  /** Launch origin metadata (editor test run vs local folder/project vs remote/Workshop). */
  getLaunchInfo: () => ModLaunchInfo;
}

export interface ModLaunchInfo {
  fromEditor: boolean;
  sourceKind: 'builtin' | 'remote' | 'inline-json' | 'local' | 'local-dir' | 'steam-workshop' | 'unknown';
  isLocal: boolean;
}

export type WeatherGroundEffect = 'none' | 'bounce' | 'ripple' | 'settle';

export interface SceneWeatherOptions {
  particleMode?: 'none' | 'motes' | 'blossom' | 'snow' | 'firefly' | 'embers' | 'dust' | 'rain' | 'hail';
  /** 0–2, 1 = normal. */
  particleDensity?: number;
  /** Optional custom sprite texture URL(s) (site path or MOD `assets/...` path) for the primary particle layer. */
  particleTexture?: string | string[];
  /** Optional size multiplier for the primary particle layer (default `1`). */
  particleScale?: number;
  /** Fraction `0–1` of primary particles rendered with `particleTexture` (default `1`; remainder uses procedural shape, e.g. spherical snow). */
  particleTextureRatio?: number;
  /** Ground-impact effect for the primary particle layer: `'bounce'` (hail), `'ripple'` (rain), `'settle'` (snow). */
  particleGroundEffect?: WeatherGroundEffect;
  /** Optional second layered particle mode (e.g. rain + snow for sleet). */
  secondaryParticleMode?: 'none' | 'motes' | 'blossom' | 'snow' | 'firefly' | 'embers' | 'dust' | 'rain' | 'hail';
  /** 0–2, defaults to `particleDensity`. */
  secondaryParticleDensity?: number;
  /** Optional custom sprite texture URL(s) for the secondary particle layer. */
  secondaryParticleTexture?: string | string[];
  /** Optional size multiplier for the secondary particle layer (default `1`). */
  secondaryParticleScale?: number;
  /** Fraction `0–1` of secondary particles rendered with `secondaryParticleTexture` (default `1`). */
  secondaryParticleTextureRatio?: number;
  /** Ground-impact effect for the secondary particle layer. */
  secondaryParticleGroundEffect?: WeatherGroundEffect;
  /** Optional ground surface overlay texture URL (site path or MOD `assets/...` path), e.g. snow ground texture. */
  groundTexture?: string;
  /** Ground surface overlay blend strength 0–1 (0 = off, 1 = full cover on outdoor flat ground). */
  groundCover?: number;
  /** Ground surface overlay tint `#rrggbb` (default `#ffffff`). */
  groundTint?: string;
  /** World-space tiling frequency for `groundTexture` (repeats per metre, 0.02–2, default `0.18`). */
  groundTileScale?: number;
  /** Hide ground grass/flowers when snow or heavy ground cover is active (defaults to `groundCover >= 0.35`). */
  hideGroundFoliage?: boolean;
  /** When `true`, also applies this weather over outdoor battle stages. */
  applyInBattle?: boolean;
  /** Exponential fog density 0–0.05 (0 = no fog). */
  fogDensity?: number;
  /** 0–3. */
  windStrength?: number;
  /** 0.5–2. */
  exposure?: number;
  /** 0–1.8. */
  saturation?: number;
  /** Colour grade `#rrggbb`. */
  tint?: string;
  /** Optional scene lighting theme override (e.g. `'night_inn'` for night lighting + lanterns, or omit to restore scene default). */
  theme?: 'village' | 'bamboo' | 'manor' | 'world' | 'altar' | 'snow' | 'night_inn';
  /** Sun elevation angle in degrees (2–88). */
  sunElevation?: number;
  /** Sun azimuth angle in degrees (0–360). */
  sunAzimuth?: number;
  /** Directional sunlight/moonlight color `#rrggbb`. */
  sunColor?: string;
  /** Directional light intensity (0–4). */
  sunIntensity?: number;
  /** Hemisphere ambient color `#rrggbb`. */
  ambientColor?: string;
  /** Fog color `#rrggbb`. */
  fogColor?: string;
  /** Optional named visual scene variant key (from `scene.variants`, e.g. `'night'`) or `null` to restore default scene assets. */
  sceneVariant?: string | null;
}

export interface ModMediaPackInfo {
  packId: string;
  label?: string;
  fileCount: number;
  totalBytes: number;
  importedAt: string;
}

export interface ModMediaPackImportResult {
  ok: boolean;
  cancelled?: boolean;
  info?: ModMediaPackInfo;
  error?: string;
}

/** Optional external image/audio data packs (`jyx3.mediaPacks.*`). */
export interface Jyx3MediaPacksSdk {
  /** Lists all optional media packs currently imported for this MOD. */
  list: () => Promise<ModMediaPackInfo[]>;
  /** Returns `true` when `packId` is imported and contains at least one media file. */
  has: (packId: string) => Promise<boolean>;
  /** Lists relative file paths inside an imported pack (e.g. `["101.jpg", "voice/201.mp3"]`). */
  listFiles: (packId: string) => Promise<string[]>;
  /** Opens a file/folder picker to import a `.zip` archive or directory into `packId`. */
  importPack: (
    packId: string,
    opts?: { mode?: 'zip' | 'folder'; label?: string }
  ) => Promise<ModMediaPackImportResult>;
  /** Removes a previously imported pack from local storage. */
  removePack: (packId: string) => Promise<boolean>;
  /** Builds a `pack://<packId>/<relPath>` URI usable in `image` widgets and `sdk.audio.playVoice`. */
  uri: (packId: string, relPath: string) => string;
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
  /** Play a single-channel voice track (supports `pack://`, `assets/...`, or URLs; replaces previous voice). */
  playVoice: (path: string, opts?: { volume?: number }) => void;
  /** Stop the currently playing voice track. */
  stopVoice: () => void;
  /** Play an independent ambient audio channel (looping by default; supports `pack://`, `assets/...`, or URLs). */
  playAmbient: (path: string, opts?: { channel?: string; volume?: number; loop?: boolean }) => void;
  /** Stop one ambient audio channel (or all channels when `channel` is omitted). */
  stopAmbient: (channel?: string) => void;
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
  readonly media: Jyx3MediaSdk;
  readonly mediaPacks: Jyx3MediaPacksSdk;
  readonly net: Jyx3NetSdk;
  readonly game: Jyx3GameSdk;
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
