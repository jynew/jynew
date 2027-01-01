import type { BattleState, CombatPopup, GridCoord, ModVideoOptions, ModVideoOutcome, RoleInstance, StoryBridgeHost } from './types';
import { t } from '../core/i18n';

/** How a fight ended, as the story / dynamic battle APIs report it. */
export type BattleOutcome = 'victory' | 'defeat' | 'retreated';

export interface DynamicBattleEnemySpec {
  characterId: string;
  level?: number;
  maxHp?: number;
  maxMp?: number;
  skills?: Array<{ skillId: string; level: number }>;
  /** Any role fields to use for this fight only (attributes, weapon, mpType...); see BattleDef enemies. */
  role?: Partial<RoleInstance>;
  /** Display name for this unit. */
  name?: string;
  /** Initial unit tags (`sdk.battle.getTag`). */
  tags?: Record<string, unknown>;
  /** Items this unit carries and may use in the fight (medicine, hidden weapons). */
  items?: Array<{ itemId: string; count: number }>;
}

/** Recorded tactical actions. Rendering them never rolls damage or grants local rewards. */
export interface BattlePlayback {
  /** Milliseconds since the beginning of the shared playback timeline when received. */
  elapsedMs?: number;
  /** A viewer can catch up to the live session after an OS suspend or a slow device. */
  maxDurationMs?: number;
  /** Initial replay speed. Does not overwrite the player's saved combat preference. */
  speed?: number;
  initial: Pick<BattleState, 'grid' | 'units' | 'turnOrder'>;
  outcome: 'victory' | 'defeat';
  frames: Array<{
    round: number;
    actor: string;
    path?: GridCoord[];
    cast?: { skillId?: string; style: string; from: GridCoord; cells: GridCoord[] };
    updates: Array<{
      id: string;
      col: number;
      row: number;
      facing: number;
      hp: number;
      mp: number;
      tili: number;
      alive: boolean;
    }>;
    popups: CombatPopup[];
  }>;
}

export interface DynamicBattleConfig {
  /** A server or a replay file can supply a resolved battle for visual playback. */
  playback?: BattlePlayback;
  /**
   * Arena: a battle-map name the MOD's battles use (e.g. `Jyx2Battle_3`), or a GLB path
   * (`assets/scenes/MyArena.glb`) whose `.meta.json` sits beside it.
   */
  mapScene?: string;
  /**
   * Optional battle definition ID selecting the matching Battlebox and spawn group from `.meta.json`
   * (supports 4-digit suffix fallback for long numeric IDs; defaults to `'9999'`).
   */
  battleId?: string;
  exp?: number;
  music?: number;
  enemies: DynamicBattleEnemySpec[];
  /** How many party members may fight (defaults to the MOD rules' maxBattlePartySize). */
  maxPartySize?: number;
  /** Party members who always join (by character id). */
  teamMates?: string[];
  /** Party members deployed automatically, skipping the party selection screen (like BattleDef.autoTeamMates). */
  autoTeamMates?: string[];
  /** Whether the player may retreat (default false). */
  canRetreat?: boolean;
  /** Battle name shown in the HUD. */
  name?: string;
  /** Pin the camera to the arena framing: no following, orbit, pan or zoom (see `BattleDef.fixedCamera`). */
  fixedCamera?: boolean;
}


export interface RoleConfigSummary {
  id: number;
  name: string;
  level: number;
  maxHp: number;
  maxMp: number;
  skills: Array<{ skillId: string; level: number }>;
}

export interface SceneApiContext {
  register: (objPath: string) => void;
  setActive: (objPath: string, active: boolean) => void;
  bindEvent: (
    idxOrPath: number | string,
    interactiveEventId?: number | string,
    useItemEventId?: number,
    enterEventId?: number
  ) => Promise<void>;
  dark: () => Promise<void>;
  light: () => Promise<void>;
  callOnce: (keyOrFn: string | (() => void | Promise<void>), fn?: () => void | Promise<void>) => Promise<void>;
  callOnceWithFlag: (
    keyOrFn: string | (() => void | Promise<void>),
    fn?: () => void | Promise<void>
  ) => Promise<void>;
  getInt: (key: string) => number;
  setInt: (key: string, value: number) => void;
  getString: (key: string) => string;
  setString: (key: string, value: string) => void;
  getBool: (key: string) => boolean;
  setBool: (key: string, value: boolean) => void;
}

/**
 * Strongly-typed story / scene event execution context passed into every `scripts/events/*.ts` function.
 *
 * Exposes all JYX2-compatible story APIs with 100% preserved semantics:
 * - `showSelectPanel` returns a 0-based index (`0` = first option)
 * - `modifyEvent` uses `-2` (keep unchanged) and `-1` (clear)
 * - `randomInt(min, max)` returns an inclusive integer in `[min, max]` (identical to Lua `math.random`)
 * - `sceneApi.callOnce` stores `_once_<key>` flags (preserving existing save compatibility)
 */
export interface StoryContext {
  readonly sceneId: string;
  readonly eventIndex: number;
  readonly useItemId?: string;

  /** Inclusive integer random in `[min, max]` (1:1 parity with Lua `math.random(min, max)`). */
  randomInt: (min: number, max?: number) => number;
  /** Weighted lower-biased integer random in `[lo, hi]` (1:1 parity with `GetImbalancedRandomInt`). */
  imbalancedRandomInt: (lo?: number, hi?: number) => number;

  // Dialogue & Choices
  talk: (roleId: number, content: string, talkName?: string, talkType?: number) => Promise<void>;
  askBattle: (prompt?: string) => Promise<boolean>;
  askJoin: (prompt?: string) => Promise<boolean>;
  askRest: (prompt?: string) => Promise<boolean>;
  showYesOrNoSelectPanel: (prompt: string) => Promise<boolean>;
  showSelectPanel: (roleId: number, prompt: string, options: string[]) => Promise<number>;
  showMessage: (msg: string) => Promise<void>;
  showToast: (msg: string) => void;
  showEthics: () => Promise<void>;
  showRepute: () => Promise<void>;
  weiShop: () => Promise<void>;
  /**
   * Opens a shop by id and waits until the player closes it. The id may name no `mod.shops`
   * entry: then the `ui.getShopConfig` hook (ctx `shopId`) supplies the whole stock.
   */
  openShop: (shopId: string | number) => Promise<void>;

  // Combat & Scene Transitions
  tryBattle: (battleId: number) => Promise<boolean>;
  tryBattleWithConfig: (cfg: DynamicBattleConfig) => Promise<boolean>;
  /** Like tryBattleWithConfig, but reports how the fight ended ('victory' | 'defeat' | 'retreated'). */
  tryBattleWithConfigEx: (cfg: DynamicBattleConfig) => Promise<BattleOutcome>;
  darkScene: () => Promise<void>;
  lightScene: () => Promise<void>;
  screenVignette: (on: boolean) => void;
  openScene: (sceneId: number) => Promise<void>;
  openAllScene: () => void;
  showEndScene: (opts?: import('./types').ShowEndSceneOptions) => Promise<void>;
  backToMainMenu: () => void;
  dead: () => void;
  askSoftStar: () => Promise<void>;
  fightForTop: () => Promise<void>;
  autoSave: () => void;

  // Media & MOD panels
  /**
   * Plays a fullscreen video (MOD-local `assets/video/xxx.mp4|webm` or URL); resolves with
   * `'ended'`, `'skipped'` (Esc / Space / Enter / click) or `'error'`. Music pauses meanwhile.
   */
  playVideo: (path: string, opts?: ModVideoOptions) => Promise<ModVideoOutcome>;
  /**
   * Opens a custom panel (`ui.renderCustomPanel`) and waits until it closes. Resolves with the
   * value given to `sdk.ui.closePanel(panelId, result)` (`undefined` if the player dismissed it).
   */
  openPanel: (panelId: string, params?: Record<string, unknown>) => Promise<unknown>;
  /** Closes the open panel (or only `panelId`) with a result for `openPanel`. */
  closePanel: (panelId?: string, result?: unknown) => void;

  // Audio & Cutscenes
  playMusic: (musicId: number) => void;
  changeMMapMusic: (musicId: number) => void;
  playWave: (waveId: number) => void;
  wait: (seconds: number) => Promise<void>;
  walkFromTo: (fromName: string | number, toName: string | number) => Promise<void>;
  setRoleFace: (dir: number) => void;
  cameraFollow: (objPath: string) => void;
  cameraFollowPlayer: () => void;
  playTimeline: (
    name: string,
    playMode?: number,
    isMovePlayer?: boolean,
    tagRole?: string,
    speed?: number
  ) => void | Promise<void>;
  playTimelineSimple: (
    name: string,
    hidePlayer?: boolean,
    hideGameObject?: string,
    hideUI?: boolean
  ) => void;
  setTimelineSpeed: (speed: number) => void;
  stopTimeline: (name: string) => void;
  movePlayer: (targetName: string, parentPath?: string, targetObj?: string) => void;
  switchRoleAnimation: (rolePath: string, animPath: string, scene?: string) => void;
  replaceSceneObject: (scene: string | number, objPath: string, state: string | number) => void;
  fixMapObject: (key: string, val: string | number) => void;
  noopVisual: (...args: unknown[]) => void;

  // Items & Inventory
  addItem: (itemId: number, count?: number) => void;
  addItemWithoutHint: (itemId: number, count?: number) => void;
  haveItem: (itemId: number) => boolean;
  haveItemBool: (itemId: number) => boolean;
  useItem: (itemId: number) => boolean;
  npcGetItem: (roleId: number, itemId: number, count?: number) => void;
  roleUseItem: (roleId: number, itemId: number) => void;
  roleUnequipItem: (roleId: number, itemId: number) => void;

  // Party & Rest
  join: (roleId: number) => void;
  joinWithoutHint: (roleId: number) => void;
  leave: (roleId: number) => void;
  inTeam: (roleId: number) => boolean;
  teamIsFull: () => boolean;
  getTeamMembersCount: () => number;
  getTeamTotalLevel: () => number;
  getTeamMaxLevel: () => number;
  judgeFemaleInTeam: () => boolean;
  allLeave: () => void;
  rest: () => void;
  restFight: () => void;
  restTeam: () => void;
  zeroAllMp: () => void;

  // Money, Ethics, Repute & Stat Judges
  getMoneyCount: () => number;
  judgeMoney: (amount: number) => boolean;
  addEthics: (delta: number) => void;
  addRepute: (delta: number) => void;
  judgeEthics: (roleId: number, low: number, high: number) => boolean;
  judgeAttack: (roleId: number, low: number, high: number) => boolean;
  judgeIQ: (roleId: number, low: number, high: number) => boolean;
  judgeHeal: (roleId: number, low: number, high: number) => boolean;
  judgeQuanzhang: (roleId: number, low: number, high: number) => boolean;
  judgeYujian: (roleId: number, low: number, high: number) => boolean;
  judgeQimen: (roleId: number, low: number, high: number) => boolean;
  judgeDefence: (roleId: number, low: number, high: number) => boolean;
  judgeWch: (roleId: number, low: number, high: number) => boolean;
  judgeAttackPoison: (roleId: number, low: number, high: number) => boolean;
  judgeSexual: (sex: number) => boolean;
  judge14BooksPlaced: () => boolean;
  checkBookAndRepute: () => boolean;

  // Role Stat & Magic Mutations
  getRoleLevel: (roleId: number) => number;
  addLevelReturnUper: (roleId: number, delta: number) => number;
  addExp: (roleId: number, delta: number) => void;
  addExpWithoutHint: (roleId: number, delta: number) => void;
  addHp: (roleId: number, delta: number) => void;
  addHpWithoutHint: (roleId: number, delta: number) => void;
  addMp: (roleId: number, delta: number) => void;
  addMpWithoutHint: (roleId: number, delta: number) => void;
  addAttack: (roleId: number, delta: number) => void;
  addAttackWithoutHint: (roleId: number, delta: number) => void;
  addDefence: (roleId: number, delta: number) => void;
  addSpeed: (roleId: number, delta: number) => void;
  addHeal: (roleId: number, delta: number) => void;
  addQuanzhang: (roleId: number, delta: number) => void;
  addYujian: (roleId: number, delta: number) => void;
  addShuadao: (roleId: number, delta: number) => void;
  addAnqi: (roleId: number, delta: number) => void;
  addQimen: (roleId: number, delta: number) => void;
  addWuchang: (roleId: number, delta: number) => void;
  addAptitude: (roleId: number, delta: number) => void;
  addAttackPoison: (roleId: number, delta: number) => void;
  addAntiPoison: (roleId: number, delta: number) => void;
  addAttr: (roleId: number, attrName: string, delta: number, dispName?: string) => void;
  learnMagic2: (roleId: number, magicId: number, noDisplay?: number) => void;
  setOneMagic: (roleId: number, idx: number, magicId: number, level: number) => void;
  setPersonMpPro: (roleId: number, val: number) => void;
  setSexual: (roleId: number, val: number) => void;
  setOneUsePoi: (roleId: number, val: number) => void;

  // Flags & Events
  setFlag: (key: string, val: string | number) => void;
  getFlag: (key: string) => string;
  setFlagInt: (key: string, val: number) => void;
  getFlagInt: (key: string) => number;
  modifyEvent: (
    scene?: number,
    eventIndex?: number,
    canPass?: number,
    changeTo?: number,
    interactiveEventId?: number,
    useItemEventId?: number,
    enterEventId?: number,
    pic0?: number,
    pic1?: number,
    pic2?: number,
    x?: number,
    y?: number,
    z?: number
  ) => Promise<void>;
  judgeScenePic: (
    scene: number,
    eventIndex: number,
    pic: number,
    _x?: number,
    _y?: number
  ) => boolean;
  judgeEventNum: (eventIndex: number, value: number) => boolean;
  judgePointEventNum: (eventIndex: number, targetEvent: number, value: number) => boolean;
  add3EventNum: (scene: number, eventIndex: number, v1: number, v2: number, v3: number) => void;
  checkEventCount: (scene: number, eventIndex: number, targetEvent: number) => number;

  // Config lookups (replacing Jyx2.ConfigMgr & GameRuntimeData:GetRole)
  getRoleConfig?: (roleId: number) => RoleConfigSummary | null;
  getItemName: (itemId: number) => string;

  // Scene API namespace (1:1 parity with `scene_api.*`)
  readonly sceneApi: SceneApiContext;

  /** Invoke a custom API registered via `jyx3.api.register(...)`. */
  callApi: <T = unknown>(name: string, ...args: unknown[]) => Promise<T>;
}

/**
 * Wraps a `StoryBridgeHost` (and optional core hook / custom API invoker) into a typed `StoryContext`.
 * Fires `bridge.*` hooks identically to the legacy Lua bridge so all MOD rules intercepting
 * `bridge.talk`, `bridge.addItem`, `bridge.join`, `bridge.tryBattle`, etc. continue working 1:1.
 */
export function createStoryContext(
  host: StoryBridgeHost,
  opts?: {
    invokeHookSync?: <TCtx extends Record<string, unknown>, TRes>(
      hookName: string,
      ctx: TCtx,
      defaultImpl: (ctx: TCtx) => TRes
    ) => TRes;
    hasHook?: (hookName: string) => boolean;
    callCustomApi?: (name: string, args: unknown[]) => Promise<unknown>;
  }
): StoryContext {
  const runBridge = <TCtx extends Record<string, unknown>, TRes>(
    hookName: string,
    ctx: TCtx,
    defaultImpl: (ctx: TCtx) => TRes
  ): TRes => {
    if (opts?.hasHook?.(hookName) && opts.invokeHookSync) {
      return opts.invokeHookSync(hookName, ctx, defaultImpl);
    }
    return defaultImpl(ctx);
  };

  const randomInt = (min: number, max?: number): number => {
    if (max === undefined) {
      const upper = Math.floor(min);
      if (upper <= 1) return 1;
      return Math.floor(Math.random() * upper) + 1;
    }
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    if (hi <= lo) return lo;
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
  };

  const imbalancedRandomInt = (lo = 1, hi = 100): number => {
    const u = Math.random() * Math.random();
    return Math.floor(lo + u * (hi - lo + 1));
  };

  let timelineSpeed = 1;

  const sceneApi: SceneApiContext = {
    register: () => {},
    setActive: (objPath, active) => {
      host.replaceSceneObject('', String(objPath ?? ''), active ? '1' : '0');
    },
    bindEvent: async (idxOrPath, interactiveEventId, useItemEventId, enterEventId) => {
      if (typeof idxOrPath === 'number') {
        await host.modifyEvent(
          -2,
          idxOrPath,
          -2,
          -2,
          typeof interactiveEventId === 'number' ? interactiveEventId : -2,
          useItemEventId ?? -2,
          enterEventId ?? -2,
          -2,
          -2,
          -2,
          -2,
          -2,
          -2
        );
      }
    },
    dark: () => host.darkScene(),
    light: () => host.lightScene(),
    callOnce: async (keyOrFn, fn) => {
      const key = typeof keyOrFn === 'function' ? 'scene_once' : String(keyOrFn);
      const callback = typeof keyOrFn === 'function' ? keyOrFn : fn;
      const flagKey = `_once_${key}`;
      if (host.getFlagInt(flagKey) === 0) {
        host.setFlagInt(flagKey, 1);
        if (callback) await callback();
      }
    },
    callOnceWithFlag: async (keyOrFn, fn) => {
      const key = typeof keyOrFn === 'function' ? 'scene_once' : String(keyOrFn);
      const callback = typeof keyOrFn === 'function' ? keyOrFn : fn;
      if (host.getFlagInt(key) === 0) {
        host.setFlagInt(key, 1);
        if (callback) await callback();
      }
    },
    getInt: (k) => host.getFlagInt(String(k)),
    setInt: (k, v) => host.setFlagInt(String(k), Math.trunc(Number(v) || 0)),
    getString: (k) => host.getFlag(String(k)),
    setString: (k, v) => host.setFlag(String(k), String(v ?? '')),
    getBool: (k) => host.getFlagInt(String(k)) !== 0,
    setBool: (k, v) => host.setFlagInt(String(k), v ? 1 : 0),
  };

  return {
    get sceneId() {
      return host.currentSceneId;
    },
    get eventIndex() {
      return host.currentEventIndex;
    },
    get useItemId() {
      return host.currentUseItemId;
    },
    randomInt,
    imbalancedRandomInt,

    talk: async (roleId, content, talkName, talkType) => {
      const resolved = runBridge(
        'bridge.talk',
        { roleId, content: String(content ?? ''), talkName, talkType },
        (c) => c
      );
      if ((resolved as { cancel?: boolean }).cancel) return;
      await host.talk(
        Number(resolved.roleId) || 0,
        String(resolved.content ?? ''),
        resolved.talkName,
        resolved.talkType
      );
    },
    askBattle: (prompt) => host.askYesNo(prompt ?? t('是否与之过招？')),
    askJoin: (prompt) => host.askYesNo(prompt ?? t('是否要求加入？')),
    askRest: (prompt) => host.askYesNo(prompt ?? t('是否休息？')),
    showYesOrNoSelectPanel: (prompt) => host.askYesNo(String(prompt ?? '')),
    showSelectPanel: (roleId, prompt, options) =>
      host.showSelectPanel(Number(roleId) || 0, String(prompt ?? ''), options.map(String)),
    showMessage: (msg) => host.showMessage(String(msg ?? '')),
    showToast: (msg) => host.showToast(String(msg ?? '')),
    showEthics: () => host.showEthics(),
    showRepute: () => host.showRepute(),
    weiShop: () => host.weiShop(),
    openShop: async (shopId) => {
      await host.openShop?.(String(shopId));
    },

    tryBattle: async (battleId) => {
      const resolved = runBridge('bridge.tryBattle', { battleId }, (c) => c);
      if ((resolved as { overrideResult?: boolean }).overrideResult !== undefined) {
        return Boolean((resolved as { overrideResult?: boolean }).overrideResult);
      }
      return host.tryBattle(Number(resolved.battleId) || 0);
    },
    tryBattleWithConfig: async (cfg) => {
      if (!host.tryDynamicBattle) return false;
      return (await host.tryDynamicBattle(cfg)) === 'victory';
    },
    tryBattleWithConfigEx: async (cfg) => {
      if (!host.tryDynamicBattle) return 'defeat';
      return host.tryDynamicBattle(cfg);
    },
    darkScene: () => host.darkScene(),
    lightScene: () => host.lightScene(),
    screenVignette: (on) => host.screenVignette(Boolean(on)),
    openScene: async (sceneId) => {
      const resolved = runBridge('bridge.openScene', { sceneId }, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      await host.openScene(Number(resolved.sceneId) || 0);
    },
    openAllScene: () => host.openAllScene(),
    showEndScene: async (opts) => {
      const resolved = runBridge('bridge.showEndScene', { options: opts }, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      await host.showEndScene((resolved as { options?: import('./types').ShowEndSceneOptions }).options ?? opts);
    },
    backToMainMenu: () => host.backToMainMenu(),
    dead: () => {
      const resolved = runBridge('bridge.dead', {}, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.dead();
    },
    askSoftStar: () => host.askSoftStar(),
    fightForTop: async () => {
      if (host.fightForTop) {
        await host.fightForTop();
      } else {
        await host.tryBattle(103);
      }
    },
    autoSave: () => host.autoSave?.(),
    playVideo: async (path, opts) => {
      if (!host.playVideo) return 'error';
      try {
        return await host.playVideo(String(path ?? ''), opts);
      } catch {
        return 'error';
      }
    },
    openPanel: async (panelId, params) => (host.openPanel ? host.openPanel(String(panelId), params) : undefined),
    closePanel: (panelId, result) => host.closePanel?.(panelId === undefined ? undefined : String(panelId), result),

    playMusic: (id) => host.playMusic(Number(id) || 0),
    changeMMapMusic: (id) => (host.changeMMapMusic ?? host.playMusic)(Number(id) || 0),
    playWave: (id) => host.playWave(Number(id) || 0),
    wait: (sec) => host.waitSeconds((Number(sec) || 0) / timelineSpeed),
    walkFromTo: async (fromName, toName) => {
      if (host.walkFromTo) await host.walkFromTo(String(fromName), String(toName));
    },
    setRoleFace: (dir) => host.setRoleFace?.(Number(dir) || 0),
    cameraFollow: (p) => host.cameraFollow?.(String(p)),
    cameraFollowPlayer: () => host.cameraFollowPlayer?.(),
    playTimeline: (name, playMode = 0, isMovePlayer = false, tagRole = '', speed) =>
      host.playTimeline?.(
        String(name),
        playMode,
        Boolean(isMovePlayer),
        String(tagRole),
        speed ?? timelineSpeed
      ),
    playTimelineSimple: (name, hidePlayer = false, hideGameObject = '', hideUI = false) =>
      host.playTimeline?.(String(name), 0, false, String(hideGameObject), 1, { hidePlayer, hideUI }),
    setTimelineSpeed: (speed) => {
      timelineSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
    },
    stopTimeline: (name) => host.stopTimeline?.(String(name)),
    movePlayer: (targetName, parentPath, targetObj) =>
      host.movePlayer?.(String(targetName), parentPath, targetObj),
    switchRoleAnimation: (rolePath, animPath, scene) =>
      host.switchRoleAnimation?.(String(rolePath), String(animPath), scene),
    replaceSceneObject: (scene, objPath, state) =>
      host.replaceSceneObject(String(scene ?? ''), String(objPath ?? ''), String(state ?? '')),
    fixMapObject: (key, val) => host.fixMapObject?.(String(key), String(val)),
    noopVisual: () => {},

    addItem: (itemId, count = 1) => {
      const resolved = runBridge(
        'bridge.addItem',
        { itemId, count, showHint: true },
        (c) => c
      );
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.addItem(Number(resolved.itemId) || 0, Number(resolved.count) || 0, Boolean(resolved.showHint));
    },
    addItemWithoutHint: (itemId, count = 1) => {
      const resolved = runBridge(
        'bridge.addItem',
        { itemId, count, showHint: false },
        (c) => c
      );
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.addItem(Number(resolved.itemId) || 0, Number(resolved.count) || 0, Boolean(resolved.showHint));
    },
    haveItem: (itemId) => host.haveItem(Number(itemId) || 0),
    haveItemBool: (itemId) => host.haveItem(Number(itemId) || 0),
    useItem: (itemId) => host.useItemMatch(Number(itemId) || 0),
    npcGetItem: (roleId, itemId, count = 1) =>
      host.npcGetItem(Number(roleId) || 0, Number(itemId) || 0, Number(count) || 1),
    roleUseItem: (roleId, itemId) => host.roleUseItem(Number(roleId) || 0, Number(itemId) || 0),
    roleUnequipItem: (roleId, itemId) =>
      host.roleUnequipItem?.(Number(roleId) || 0, Number(itemId) || 0),

    join: (roleId) => {
      const resolved = runBridge('bridge.join', { roleId, showHint: true }, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.join(Number(resolved.roleId) || 0, Boolean(resolved.showHint));
    },
    joinWithoutHint: (roleId) => {
      const resolved = runBridge('bridge.join', { roleId, showHint: false }, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.join(Number(resolved.roleId) || 0, Boolean(resolved.showHint));
    },
    leave: (roleId) => {
      const resolved = runBridge('bridge.leave', { roleId, showHint: true }, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.leave(Number(resolved.roleId) || 0, Boolean(resolved.showHint));
    },
    inTeam: (roleId) => host.inTeam(Number(roleId) || 0),
    teamIsFull: () => host.teamIsFull(),
    getTeamMembersCount: () => host.getTeamMembersCount(),
    getTeamTotalLevel: () => host.getTeamTotalLevel(),
    getTeamMaxLevel: () => host.getTeamMaxLevel(),
    judgeFemaleInTeam: () => host.judgeFemaleInTeam(),
    allLeave: () => host.allLeave(),
    rest: () => host.rest(),
    restFight: () => (host.restFight ?? host.rest)(),
    restTeam: () => host.restTeam(),
    zeroAllMp: () => host.zeroAllMp(),

    getMoneyCount: () => host.getMoneyCount(),
    judgeMoney: (amount) => host.judgeMoney(Number(amount) || 0),
    addEthics: (delta) => {
      const resolved = runBridge('bridge.addEthics', { delta: Number(delta) || 0 }, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.addEthics(Number(resolved.delta) || 0);
    },
    addRepute: (delta) => {
      const resolved = runBridge('bridge.addRepute', { delta: Number(delta) || 0 }, (c) => c);
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.addRepute(Number(resolved.delta) || 0);
    },
    judgeEthics: (roleId, low, high) => host.judgeEthics(roleId, low, high),
    judgeAttack: (roleId, low, high) => host.judgeAttack(roleId, low, high),
    judgeIQ: (roleId, low, high) => host.judgeIQ(roleId, low, high),
    judgeHeal: (roleId, low, high) => host.judgeHeal(roleId, low, high),
    judgeQuanzhang: (roleId, low, high) => host.judgeQuanzhang(roleId, low, high),
    judgeYujian: (roleId, low, high) => host.judgeYujian(roleId, low, high),
    judgeQimen: (roleId, low, high) => host.judgeQimen(roleId, low, high),
    judgeDefence: (roleId, low, high) => host.judgeDefence(roleId, low, high),
    judgeWch: (roleId, low, high) => host.judgeWch?.(roleId, low, high) ?? false,
    judgeAttackPoison: (roleId, low, high) => host.judgeAttackPoison?.(roleId, low, high) ?? false,
    judgeSexual: (sex) => host.judgeSexual(sex),
    judge14BooksPlaced: () => host.judge14BooksPlaced(),
    checkBookAndRepute: () => host.checkBookAndRepute(),

    getRoleLevel: (roleId) => host.getRoleLevel(roleId),
    addLevelReturnUper: (roleId, delta) => host.addLevelReturnUper?.(roleId, delta) ?? 0,
    addExp: (roleId, delta) => host.addExp(roleId, delta, true),
    addExpWithoutHint: (roleId, delta) => host.addExp(roleId, delta, false),
    addHp: (roleId, delta) => host.addHp(roleId, delta, true),
    addHpWithoutHint: (roleId, delta) => host.addHp(roleId, delta, false),
    addMp: (roleId, delta) => host.addMp(roleId, delta, true),
    addMpWithoutHint: (roleId, delta) => host.addMp(roleId, delta, false),
    addAttack: (roleId, delta) => host.addAttack(roleId, delta),
    addAttackWithoutHint: (roleId, delta) => host.addAttack(roleId, delta),
    addDefence: (roleId, delta) => host.addDefence(roleId, delta),
    addSpeed: (roleId, delta) => host.addSpeed(roleId, delta),
    addHeal: (roleId, delta) => host.addHeal(roleId, delta),
    addQuanzhang: (roleId, delta) => host.addQuanzhang(roleId, delta),
    addYujian: (roleId, delta) => host.addYujian(roleId, delta),
    addShuadao: (roleId, delta) => host.addShuadao(roleId, delta),
    addAnqi: (roleId, delta) => host.addAnqi(roleId, delta),
    addQimen: (roleId, delta) => host.addQimen(roleId, delta),
    addWuchang: (roleId, delta) => host.addWuchang(roleId, delta),
    addAptitude: (roleId, delta) => host.addAptitude(roleId, delta),
    addAttackPoison: (roleId, delta) => host.addAttackPoison(roleId, delta),
    addAntiPoison: (roleId, delta) => host.addAntiPoison(roleId, delta),
    addAttr: (roleId, attrName, delta, dispName = '') => {
      const resolved = runBridge(
        'bridge.addAttr',
        { roleId, attrName: String(attrName), delta: Number(delta) || 0, dispName: String(dispName) },
        (c) => c
      );
      if ((resolved as { cancel?: boolean }).cancel) return;
      host.addAttr(resolved.roleId, resolved.attrName, resolved.delta, resolved.dispName);
    },
    learnMagic2: (roleId, magicId, noDisplay = 0) =>
      host.learnMagic2(roleId, magicId, Number(noDisplay) || 0),
    setOneMagic: (roleId, idx, magicId, level) => host.setOneMagic(roleId, idx, magicId, level),
    setPersonMpPro: (roleId, val) => host.setPersonMpPro(roleId, val),
    setSexual: (roleId, val) => host.setSexual(roleId, val),
    setOneUsePoi: (roleId, val) => host.setOneUsePoi(roleId, val),

    setFlag: (k, v) => host.setFlag(String(k), String(v ?? '')),
    getFlag: (k) => host.getFlag(String(k)),
    setFlagInt: (k, v) => host.setFlagInt(String(k), Math.trunc(Number(v) || 0)),
    getFlagInt: (k) => host.getFlagInt(String(k)),
    modifyEvent: async (
      sc = -2,
      evIdx = -2,
      canPass = -2,
      changeTo = -2,
      iEv = -2,
      uEv = -2,
      eEv = -2,
      p0 = -2,
      p1 = -2,
      p2 = -2,
      x = -2,
      y = -2,
      z = -2
    ) => {
      const resolved = runBridge(
        'bridge.modifyEvent',
        { sc, evIdx, canPass, changeTo, iEv, uEv, eEv, p0, p1, p2, x, y, z },
        (c) => c
      );
      if ((resolved as { cancel?: boolean }).cancel) return;
      await host.modifyEvent(
        resolved.sc,
        resolved.evIdx,
        resolved.canPass,
        resolved.changeTo,
        resolved.iEv,
        resolved.uEv,
        resolved.eEv,
        resolved.p0,
        resolved.p1,
        resolved.p2,
        resolved.x,
        resolved.y,
        resolved.z
      );
    },
    judgeScenePic: (sc, evIdx, pic) => host.judgeScenePic?.(sc, evIdx, pic) ?? false,
    judgeEventNum: (evIdx, val) => host.judgeEventNum(evIdx, val),
    judgePointEventNum: (evIdx, targetEv, val) => host.judgePointEventNum(evIdx, targetEv, val),
    add3EventNum: (sc, evIdx, v1, v2, v3) => host.add3EventNum(sc, evIdx, v1, v2, v3),
    checkEventCount: (sc, evIdx, targetEv) => host.checkEventCount(sc, evIdx, targetEv),

    getRoleConfig: host.getRoleConfig,
    getItemName: (itemId) => host.getItemName?.(itemId) ?? t('物品{itemId}', { itemId }),
    sceneApi,
    callApi: async <T = unknown>(name: string, ...args: unknown[]): Promise<T> => {
      if (!opts?.callCustomApi) {
        throw new Error(`Custom API "${name}" is not available in this context`);
      }
      return (await opts.callCustomApi(name, args)) as T;
    },
  };
}
