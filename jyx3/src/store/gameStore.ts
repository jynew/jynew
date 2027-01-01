import { create } from 'zustand';
import { countStoryUpdate, pendingStoryYield, settleStoryResult } from './storyYield';
import { audioEngine, resolveModMusicPrefix } from '../assets/audioEngine';
import { AUTOSAVE_SLOT_ID, filterSavesForMod, resolveAutosaveSlotId } from '../core/save/saveIsolation';
import { convertV1Archive, pickImportSlots, type V1SaveBundle } from '../core/save/v1Save';
import { setSceneObjectVisible } from '../core/rpg/sceneObjects';
import { getModRules, mergeModRules, SAVE_RULES_KEY, setModRulesSource, type RoleAttrCapKey } from '../core/rules/modRules';
import { parseStoryConsoleCall, resolveStoryConsoleCall } from '../core/runtime/storyConsole';
import { createStoryContext } from '../sdk/story';
import { getPartyLeader, reorderParty } from '../core/rpg/partyOrder';
import { migrateSaveSexes, normalizeSex, sexIdOfKind, sexKind } from '../core/rpg/sex';
import { sceneEntryBlock } from '../core/rpg/sceneEntry';
import { claimStuckCompanionItems } from '../core/save/companionItemRepair';
import type { BattleEnemySlot, ModRules } from '../core/schema/modSchema';
import type { DynamicBattleEnemySpec } from '../sdk/story';
import { resolveDynamicBattleArena } from '../core/mod/dynamicBattleArena';
import { setCustomClipsSource } from '../assets/customClips';
import { setCustomVfxSource } from '../assets/customVfx';
import { setMaterialLibrarySource, setModelProfileSource } from '../assets/modelProfiles';
import { setRegisteredWeaponOverlaySource } from '../assets/assetResolver';
import { withBasePath } from '../platform/basePath';
import { fetchWithRetry } from '../platform/resilientFetch';
import { getSteamLobbyTransport } from '../platform/steamNetworking';
import {
  advanceTurn,
  applyBattleVictoryRewards,
  battleSpeedFactor,
  clampBattleSpeed,
  isUnitAIControlled,
  nextBattleSpeed,
  setBattleUnitTeam,
  spawnBattleUnitInState,
  DEFAULT_BATTLE_SPEED_STEPS,
  applyStartOfTurnPoisonHurt,
  computeBestAIAction,
  createBattleState,
  deferTurnWait,
  executeAICustomAction,
  applyBattleUnitPatch,
  executeDepoisonAction,
  executeHealAction,
  executeItemInBattle,
  executeMove,
  executeRest,
  executeSkill,
  executeUsePoison,
  getActiveUnit,
  retreatBattle,
  revertMove,
  type BattleState,
  type BattleUnit,
  type GridCoord,
} from '../core/battle/battleEngine';
import { pruneBuffTurns, setBuffDefSource } from '../core/battle/battleBuffs';
import { runEventGraph, type EventRuntimeBridge } from '../core/events/eventRunner';
import { toLuaArray, type BattleExtraUnitSpec, type BattlePartySelectConfig, type CoreHookInvoker } from '../core/extensions/coreHookTypes';
import type {
  ModExtensionHostAdapter,
  ModExtensionLogEntry,
  ModOpenBagOptions,
  ModTeleportOptions,
} from '../core/extensions/coreHookTypes';
import type { TeleportSource } from '../sdk/hooks';
import { copyTextToClipboard } from '../platform/clipboard';
import { createAiFetch } from '../platform/aiHttp';
import { isTauriRuntime } from '../platform/storage';
import {
  hasModMediaPack,
  importModMediaPack,
  listModMediaPackFiles,
  listModMediaPacks,
  openExternalUrlNative,
  removeModMediaPack,
  setActiveMediaPackModId,
} from '../platform/mediaPacks';
import {
  computeScriptsContentHash,
  parseEventTriggerRef,
  resolveModEntryScriptKey,
  TsModRuntime,
} from '../core/runtime';
import type { BattlePlayback, StoryBridgeHost } from '../sdk';
import { applyPlaybackFrame, movePlaybackActor, parseBattlePlayback, playbackTimeline, scalePlaybackTiming } from '../core/battle/battlePlayback';
import {
  addInventoryItem,
  applyCraftedItemsToInventory,
  applyExpAndLevelUp,
  buildItemMap,
  canUseItem,
  createRoleInstance,
  depoisonAllyOutOfBattle,
  expNeededForLevel,
  getEffectiveStats,
  getRoleMaxTili,
  healAllyOutOfBattle,
  learnMagicOnRole,
  limitRoleAttrs,
  removeInventoryItem,
  restParty,
  useItemOnRole,
} from '../core/rpg/roleLogic';
import type {
  BattleDef,
  ModPackage,
  SceneDef,
  SkillCategory,
  SkillVfxConfig,
  SkillVfxLayer,
} from '../core/schema/modSchema';
import type { GameSaveData, InventoryEntry, RoleInstance } from '../core/schema/saveSchema';
import { createBlankMod } from '../data/blankMod';
import {
  deleteStoredMod,
  listSaveSlots,
  listStoredMods,
  readDiskModStorage,
  saveGameSlot,
  saveStoredMod,
  writeDiskModStorage,
} from '../platform/storage';
import type { ModSourceKind } from '../core/store/modSourceSchema';
import type { LocalProjectBinding } from '../platform/localWorkspace';
import { unpackBundledModAssets } from '../platform/modPortableExport';
import { splitBundledAssets } from '../core/mod/modBundle';
import {
  isProtectedModEnvelope,
  unpackProtectedModEnvelope,
  type ProtectedModEnvelope,
} from '../core/mod/modProtection';
import { clearStoreEntryCoverCacheForMod, stageBundledModAssets } from '../platform/localWorkspace';
import { useModStore } from './modStore';

export type AppMode = 'store' | 'title' | 'playing' | 'editor' | 'assets' | 'workshop';

export type EnginePermissionChoice = 'grant' | 'standard' | 'deny';

export interface PendingEnginePermission {
  modId: string;
  modName: string;
  author: string;
  sourceName?: string;
  scriptCount: number;
  scriptHash: string;
  engineApi?: string;
  engineApiVersion: string;
  apiCompatible: boolean;
  /** `prompt`: may grant; otherwise only standard mode or refusal are offered. */
  decision: EnginePermissionDecision;
}

export interface ActiveModOrigin {
  sourceKind: ModSourceKind;
  sourceId?: string;
  sourceName?: string;
  writable?: boolean;
  binding?: LocalProjectBinding;
}

export interface CutsceneCommand {
  id: number;
  type:
    | 'face'
    | 'timeline'
    | 'stop_timeline'
    | 'move'
    | 'walk_from_to'
    | 'open_chest'
    | 'camera_follow'
    | 'switch_anim'
    | 'npc_behavior';
  dir?: number;
  name?: string;
  tagRole?: string;
  speed?: number;
  isMovePlayer?: boolean;
  waitForEnd?: boolean;
  simple?: { hidePlayer: boolean; hideUI: boolean };
  targetName?: string;
  parentPath?: string;
  targetObj?: string;
  fromName?: string;
  toName?: string;
  entityKey?: string;
  chestId?: string;
  displayType?: 'hide' | 'setOpened';
  prefabKey?: string;
  targetPath?: string;
  rolePath?: string;
  animPath?: string;
  scene?: string;
  npcId?: string;
  npcAction?: 'start' | 'stop' | 'pause' | 'resume' | 'moveTo';
  npcPos?: { x: number; y: number; z: number };
  npcRotY?: number;
  npcMoveAnim?: string;
  npcArriveAnim?: string;
}

export interface DialoguePromptVariantWithSpeaker {
  speakerId?: string;
  speakerName?: string;
  portraitId?: string;
}

export type DialoguePrompt =
  | {
      kind: 'talk';
      speakerId: string;
      speakerName: string;
      portraitId: string;
      text: string;
      side: 'left' | 'right';
      resolve: () => void;
    }
  | {
      kind: 'message';
      text: string;
      resolve: () => void;
    }
  | {
      kind: 'yesno';
      prompt: string;
      speakerId?: string;
      speakerName?: string;
      portraitId?: string;
      resolve: (yes: boolean) => void;
    }
  | {
      kind: 'choice';
      prompt: string;
      options: string[];
      speakerId?: string;
      speakerName?: string;
      portraitId?: string;
      resolve: (index: number) => void;
    };

export interface EndingState {
  title: string;
  summary: string;
  endingKind: 'good' | 'neutral' | 'bad';
  seal?: string;
  lines?: string[];
  footer?: string;
  hideDefaultStats?: boolean;
  hideDefaultFooter?: boolean;
  scroll?: boolean;
  scrollDurationMs?: number;
  returnToTitleOnly?: boolean;
  resolve: () => void;
}

export interface EventOverride {
  interactiveEventId?: string;
  useItemEventId?: string;
  enterEventId?: string;
  visible?: boolean;
  eventNum?: number;
}

export interface WorldBoatState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  onBoat: boolean;
  areaMask: number;
}

export interface GameRuntimeState {
  sceneId: string;
  playerPos: { x: number; y: number; z: number; rotY: number };
  lastWorldPos?: { x: number; y: number; z: number; rotY: number };
  silver: number;
  party: RoleInstance[];
  allRoles: Record<string, RoleInstance>;
  inventory: InventoryEntry[];
  flags: Record<string, boolean | number | string>;
  openedChests: string[];
  openedChestIds: string[];
  triggeredOnce: string[];
  hiddenEntities: string[];
  eventOverrides: Record<string, EventOverride>;
  eventCounters: Record<string, number>;
  eventPics: Record<string, number>;
  fixObjectFlags: Record<string, string>;
  sceneObjectStates: Record<string, boolean>;
  sceneRoleAnimations?: Record<string, string>;
  shopBoughtCounts: Record<string, number>;
  itemOwners: Record<string, string>;
  leaveMusicOverride: Record<string, string>;
  worldBoat?: WorldBoatState;
  startDateIso: string;
  questLog: string[];
  startedAtMs: number;
  modData?: Record<string, unknown>;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warn';
}

export interface BattleUiMode {
  mode:
    | 'menu'
    | 'move'
    | 'skill'
    | 'item'
    | 'use_poison'
    | 'heal'
    | 'depoison'
    | 'animating';
  selectedSkillId?: string;
  selectedItemId?: string;
}

export interface BattleStanceCue {
  unitId: string;
  skillId?: string;
  category?: SkillCategory;
  weaponCode?: number;
  key: number;
}

export interface BattleSnapCue {
  unitId: string;
  coord: GridCoord;
  facingRotY?: number;
  key: number;
}

export interface BattleUnitClipCue {
  unitId: string;
  clip: 'use_item' | 'anqi';
  key: number;
}

export interface BattleMovePathPayload {
  unitId: string;
  path: GridCoord[];
  key: number;
}

export interface BattleResultSummary {
  battleName: string;
  outcome: 'victory' | 'defeat' | 'retreated';
  lines: string[];
  resolve: () => void;
}

import type { GraphicsQuality, ViewportMode } from '../engine/core/types';
import { deviceQuality } from '../engine/core/graphicsQuality';
import { setActiveModI18nContext, t as tr, tMod } from '../core/i18n';
import { applySaveTransform, transformSaveForWrite, transformSaveOnLoad } from '../core/save/saveTransforms';
import {
  pruneSlotTriggeredOnce,
  repairLegacyEventState,
  repairRoamingShopKeepers,
  resolveRoamingMerchantEventId,
} from '../core/save/legacyTriggerRepair';
import { buildDebugSaveFromConfig } from '../core/save/createTeamDebug';
import { readCreateTeamDebugFile, saveWebCreateTeamDebugText } from '../platform/createTeamDebug';
import { ENGINE_API_VERSION, satisfiesEngineApi } from '../core/runtime/engineOverrides';
import {
  decideEnginePermission,
  hasEnginePermission,
  type EnginePermissionDecision,
} from '../core/runtime/enginePermissionPolicy';
import {
  getRuntimePlatform,
  isEngineTrusted,
  readAllowOnlineEngineMods,
  rememberEngineTrust,
  resolveModTrustSource,
  writeAllowOnlineEngineMods,
} from '../platform/engineModTrust';
import { createEngineHostBindings } from '../platform/engineHostBindings';
import { createPanelResultBroker } from '../core/runtime/panelResultBroker';
import { playModVideo, stopAllModVideos } from './mediaStore';
import { requestNewGameFromTitle } from './titleFlowStore';
import { isBattleVfxEnabledForMod, setBattleVfxEnabledForMod } from '../engine/battle/battleVfxSwitch';

/** Waiters of `await sdk.ui.openPanel(...)` / `ctx.openPanel(...)`, settled when the panel leaves. */
const customPanelResults = createPanelResultBroker();

function loadSavedQuality(): GraphicsQuality | undefined {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('jyx3_graphics_quality') : null;
    if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'extreme') return raw;
  } catch {
    // Ignore storage restriction
  }
  return undefined;
}

const savedGraphicsQuality = loadSavedQuality();

function loadSavedViewportMode(): ViewportMode {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('jyx3_viewport_mode') : null;
    if (raw === 'topdown' || raw === 'topdown_close' || raw === 'follow') return raw;
  } catch {
    // Ignore storage restriction
  }
  return 'topdown';
}

function loadSavedBattleSpeed(): number {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('jyx3_battle_speed') : null;
    if (raw) return clampBattleSpeed(raw);
  } catch {
    // Ignore storage restriction
  }
  return 1;
}

function loadSavedBattleCameraFollow(): boolean {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('jyx3_battle_camera_follow') : null;
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // Ignore storage restriction
  }
  return true;
}

export type InteractTargetNameMode = 'auto' | 'show' | 'hide';

function loadSavedInteractTargetNameMode(): InteractTargetNameMode {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('jyx3_interact_target_name_mode')
        : null;
    if (raw === 'show' || raw === 'hide' || raw === 'auto') return raw;
  } catch {
    // Ignore storage restriction
  }
  return 'auto';
}

interface PendingVfxPayload {
  style: string;
  vfxConfig?: SkillVfxConfig;
  castVfx?: SkillVfxLayer;
  blockVfx?: SkillVfxLayer;
  blockVfxAdd?: SkillVfxLayer;
  skillName?: string;
  skillId?: string;
  category?: SkillCategory;
  weaponCode?: number;
  fromCell?: GridCoord;
  cells: GridCoord[];
  attackerUnitId?: string;
  targetUnitIds?: string[];
  impactDelayMs?: number;
  isGhostShadowOn?: boolean;
  ghostShadowColor?: string;
  behitDelayMs?: number;
  durationMs?: number;
  skillNameDelayMs?: number;
  key: number;
}

export interface PendingBattleSelectState {
  battleDef: BattleDef;
  requiredIds: string[];
  maxSize: number;
  /** MOD rules from `battle.getPartySelectConfig` (title, preselect, locked members…). */
  config?: BattlePartySelectConfig;
  resolve: (selectedIds: string[] | null) => void;
}

interface GameStoreState {
  appMode: AppMode;
  returnToEditorAfterTest: boolean;
  activeMod: ModPackage;
  activeModOrigin: ActiveModOrigin | null;
  builtinMods: Array<{ id: string; label: string; subtitle: string; url?: string }>;
  loadingMod: boolean;
  customMods: ModPackage[];
  saves: GameSaveData[];
  /** In-memory temporary save generated from `CreateTeamDebug.txt` (never written to cloud saves). */
  tempDebugSave: GameSaveData | null;
  tempDebugSource: string | null;
  /** Incremented whenever persistent MOD storage (`sdk.storage`) is hydrated or imported. */
  modStorageRev: number;
  runtime: GameRuntimeState | null;
  battle: BattleState | null;
  activeBattleDef: BattleDef | null;
  battleBanner: string | null;
  battleUi: BattleUiMode;
  battleLastSkillByUnit: Record<string, string>;
  battleLastSkillByRole: Record<string, string>;
  autoBattle: boolean;
  /** Battle speed scale (0.5–8). */
  battleSpeed: number;
  /**
   * Set when a teleport keeps the current scene (`sdk.state.teleport`, story teleport): the view
   * warps the player there, since it only re-reads `runtime.playerPos` when the scene changes.
   */
  playerWarp: { seq: number; sceneId: string; pos: { x: number; y: number; z: number; rotY: number } } | null;
  /** Automatically frame the active unit during tactical battles. */
  battleCameraFollow: boolean;
  interactTargetNameMode: InteractTargetNameMode;
  /** Speeds the HUD speed button cycles through (`null` = engine default). */
  battleSpeedSteps: number[] | null;
  /** `sdk.game.setSceneWeather` of the MOD `modId` (the view ignores it under any other MOD). */
  sceneWeather: { modId: string; weather: Record<string, unknown> } | null;
  graphicsQuality: GraphicsQuality;
  automaticGraphics: boolean;
  viewportMode: ViewportMode;
  battleResultSummary: BattleResultSummary | null;
  pendingVfx: PendingVfxPayload | null;
  battlePopupDelayMs: number;
  battleStanceCue: BattleStanceCue | null;
  battleSnapCue: BattleSnapCue | null;
  battleUnitClipCue: BattleUnitClipCue | null;
  lastMovePath: BattleMovePathPayload | null;
  dialogue: DialoguePrompt | null;
  activeShopId: string | null;
  shopResolve: (() => void) | null;
  /** Pending `sdk.ui.openBag` request; GamePlayView opens the bag and BagModal consumes it. */
  bagRequest: (ModOpenBagOptions & { seq: number }) | null;
  /** Pending `sdk.battle.inspectUnit` request; the tactical HUD opens / closes its inspect panel. */
  battleInspectRequest: { unitId: string | null; seq: number } | null;
  ending: EndingState | null;
  gameOver: boolean;
  screenRedFlash: boolean;
  pendingBattleSelect: PendingBattleSelectState | null;
  pendingOwnerTransfer: { itemId: string; roleIndex: number; currentOwnerName: string } | null;
  pendingCastration: { itemId: string; roleIndex: number } | null;
  isEventRunning: boolean;
  isEventBlockingInput: boolean;
  eventTraceEnabled: boolean;
  activeEventStack: EventTraceEntry[];
  lastEventTrace: EventTraceEntry | null;
  debugLogs: ModExtensionLogEntry[];
  clearDebugLogs: () => void;
  isTimelineActive: boolean;
  cutsceneWaitActive: boolean;
  cutsceneQueue: CutsceneCommand[];
  screenDark: boolean;
  screenVignette: boolean;
  toasts: ToastMessage[];
  audioMuted: boolean;
  routeHydrated: boolean;
  /** Non-null while an interactive save load is in progress (closes modal & blocks double-click). */
  pendingSaveLoadLabel: string | null;
  /** Monotonic counter incremented on every `loadFromSave` so same-scene reloads reset curtains/pos. */
  saveLoadSeq: number;
  modExtensionRuntime: TsModRuntime | null;
  pendingScriptTrust: {
    modId: string;
    modName: string;
    scriptCount: number;
    scriptHash: string;
  } | null;
  /** Engine permission request waiting for the player's answer (ModEnginePermissionModal). */
  pendingEnginePermission: PendingEnginePermission | null;
  /** Global setting: allow MODs from outside this device to request the engine permission. */
  allowOnlineEngineMods: boolean;
  activeCustomPanel: {
    panelId: string;
    params?: Record<string, unknown>;
    activeTabId?: string;
    version: number;
  } | null;

  initPersistence: () => Promise<void>;
  resolveScriptTrust: (trusted: boolean) => void;
  resolveEnginePermission: (choice: EnginePermissionChoice) => void;
  setAllowOnlineEngineMods: (allow: boolean) => void;
  /** Resolves with the panel's close result (`closeCustomPanel(id, result)`) once it closes. */
  openCustomPanel: (panelId: string, params?: Record<string, unknown>) => Promise<unknown>;
  closeCustomPanel: (panelId?: string, result?: unknown) => void;
  setCustomPanelTab: (tabId: string) => void;
  refreshCustomPanel: () => void;
  invokeCustomLuaApi: (apiName: string, args?: unknown[]) => Promise<unknown>;
  _createLuaBridgeHost: (ctx?: {
    eventIndex?: number;
    useItemId?: string;
    ensureInputBlocked?: () => void;
    onTimelinePlayed?: () => void;
    onPlayerAnimSwitched?: () => void;
  }) => StoryBridgeHost;
  setRouteHydrated: (hydrated: boolean) => void;
  setPendingSaveLoad: (label: string | null) => void;
  restoreRuntimeSession: (
    mod: ModPackage,
    runtime: GameRuntimeState,
    opts?: {
      origin?: ActiveModOrigin;
      fromEditor?: boolean;
      playtimeSec?: number;
    }
  ) => void;
  selectBuiltinMod: (modId: string) => Promise<void>;
  /** Pass `origin` whenever the MOD differs from the active one; omitting it keeps the current origin. */
  setActiveMod: (mod: ModPackage, origin?: ActiveModOrigin | null) => void;
  setActiveModOrigin: (origin: ActiveModOrigin | null) => void;
  launchModFromStore: (
    mod: ModPackage,
    target?: 'title' | 'editor',
    origin?: ActiveModOrigin
  ) => void;
  exitToStore: () => void;
  saveCustomMod: (mod: ModPackage | ProtectedModEnvelope) => Promise<void>;
  removeCustomMod: (modId: string) => Promise<void>;
  setAppMode: (mode: AppMode) => void;
  toggleAudio: () => void;
  setGraphicsQuality: (quality: GraphicsQuality | 'auto') => void;
  setViewportMode: (mode: ViewportMode) => void;
  setBattleCameraFollow: (enabled: boolean) => void;
  setInteractTargetNameMode: (mode: InteractTargetNameMode) => void;
  pushToast: (text: string, tone?: 'info' | 'success' | 'warn') => void;
  ackCutsceneCommands: (upToId: number) => void;
  resolveCutsceneCommand: (cmdId: number) => void;
  skipCutsceneWait: () => void;
  setWorldBoatState: (boat: WorldBoatState) => void;
  resolveBattlePartySelect: (selectedIds: string[] | null) => void;
  confirmOwnerTransfer: () => void;
  cancelOwnerTransfer: () => void;
  confirmCastrateAndUse: () => void;
  cancelCastration: () => void;
  runDebugCommand: (rawCmd: string) => Promise<boolean>;
  /** `console.canOpen` verdict: whether the debug console may open now (default: allowed). */
  checkCanOpenConsole: (source: 'hotkey' | 'menu') => { allow: boolean; hidden?: boolean; reason?: string };

  startNewGame: (
    protagonistRole?: RoleInstance,
    fromEditor?: boolean,
    startSceneOverride?: string,
    /** `params` reach `game.onNewGame` (title buttons, `sdk.game.startNewGame`). */
    opts?: { params?: Record<string, unknown> }
  ) => void;
  exitToTitle: () => void;
  returnToEditor: () => void;

  getCurrentScene: () => SceneDef | undefined;
  updatePlayerPos: (pos: { x: number; y: number; z: number; rotY: number }) => void;
  interactWithTarget: (
    target: { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string },
    useItemId?: string
  ) => Promise<void>;
  triggerSceneEventById: (triggerId: string) => Promise<void>;
  runEventById: (
    eventId: string,
    ctx?: {
      eventIndex?: number;
      entityKey?: string;
      useItemId?: string;
      deferInputBlock?: boolean;
    }
  ) => Promise<void>;
  /** `force` skips portal entry checks; `opts.source` defaults to `debug` when forced, else `portal`. */
  teleportToScene: (
    sceneId: string,
    force?: boolean,
    opts?: { source?: TeleportSource; spawn?: string; pos?: ModTeleportOptions['pos'] }
  ) => void;

  useOrEquipInventoryItem: (
    itemId: string,
    roleIndex: number,
    /** Prompts the player has already accepted; each one only skips its own check. */
    confirmed?: { ownerTransfer?: boolean; castration?: boolean }
  ) => void;
  healPartyMemberOutOfBattle: (healerIdx: number, targetIdx: number) => void;
  depoisonPartyMemberOutOfBattle: (healerIdx: number, targetIdx: number) => void;
  leavePartyMember: (roleIdx: number) => Promise<void>;
  /** `rpg.canLeaveParty` verdict for the leave button (protagonist never leaves by default). */
  getLeavePartyGate: (roleIdx: number) => { allow: boolean; hidden?: boolean; reason?: string; runApi?: string };
  /** Bag use of an item with `usableFromBag` (no role picked; `rpg.onUseItemNoTarget`). */
  useItemFromBag: (itemId: string) => void;
  /** Opens a shop by id (may be virtual, see `ui.getShopConfig`); resolves on close. */
  openShopById: (shopId: string) => Promise<void>;
  openBag: (opts?: ModOpenBagOptions) => void;
  /** `entry` overrides the price / stock of `mod.shops` (shops configured by `ui.getShopConfig`). */
  buyShopItem: (shopId: string, itemId: string, qty?: number, entry?: { price: number; stock: number }) => void;
  closeShop: () => void;

  saveToSlot: (slotId: string, label?: string) => Promise<void>;
  /**
   * Turns 1.x saves into saves of the active MOD, in free slots only, and hands the MOD's own 1.x files
   * to `game.onImportV1`. Returns how many saves were written and which archives could not be used.
   */
  importV1Saves: (bundle: V1SaveBundle) => Promise<{ imported: number; failed: number[]; modData: boolean }>;
  /** `game.canSave` verdict (`jyx2Meta.saveWorldMapOnly` by default); autosave when slotId is `autosave`. */
  checkCanSave: (slotId: string) => { allow: boolean; reason?: string };
  /** `game.canLoad` verdict while playing. */
  checkCanLoad: (slotId: string) => { allow: boolean; reason?: string };
  loadFromSave: (save: GameSaveData) => void;
  syncCreateTeamDebugSave: (opts?: { forceToast?: boolean }) => Promise<GameSaveData | null>;
  applyCreateTeamDebugText: (
    text: string,
    sourcePath?: string
  ) => { ok: boolean; warnings: string[]; save: GameSaveData | null };
  clearTempDebugSave: () => void;

  // Battle actions
  setBattleMode: (ui: BattleUiMode) => void;
  notifyBattleVisualReady: (battleId: string) => void;
  toggleAutoBattle: () => void;
  toggleBattleSpeed: () => void;
  setBattleSpeed: (scale: number) => void;
  performBattleMove: (to: GridCoord) => void;
  performBattleUndoMove: () => boolean;
  performBattleSkill: (skillId: string, targetPos: GridCoord) => void;
  performBattleItem: (itemId: string, targetPos: GridCoord) => void;
  performBattleSelfItem: (itemId: string) => void;
  performBattleUsePoison: (targetPos: GridCoord) => void;
  performBattleHeal: (targetPos: GridCoord) => void;
  performBattleDepoison: (targetPos: GridCoord) => void;
  performBattleWait: () => void;
  performBattleRest: () => void;
  performBattleEndTurn: () => void;
  performBattleRetreat: () => void;
}

let battlePromiseResolver: ((outcome: 'victory' | 'defeat' | 'retreated') => void) | null = null;
let battleVisualReadyResolver: ((battleKey: string) => void) | null = null;
let pendingVisualReadyBattleKey: string | null = null;
let activeBattleSessionId = 0;
let interruptReplay: (() => void) | null = null;
const playbackNow = () => typeof performance === 'undefined' ? Date.now() : performance.now();
type BattleTurnPhase =
  | 'idle'
  | 'turn_start_delay'
  | 'manual'
  | 'manual_moving'
  | 'ai_scheduled'
  | 'ai_moving'
  | 'acting'
  | 'advancing';

const activeBattleTimers = new Set<ReturnType<typeof setTimeout>>();
let scheduledAdvanceTurnKey: string | null = null;
let aiTurnInFlightKey: string | null = null;
let battleTurnPhase: BattleTurnPhase = 'idle';
let pendingAiSchedule: {
  timer: ReturnType<typeof setTimeout>;
  sessionId: number;
  turnKey: string;
  token: number;
} | null = null;
let nextAiScheduleToken = 1;
/** Re-decisions within one AI turn after a custom action kept it open (`endTurn: false`). */
let aiCustomRedecide = { key: '', count: 0 };
let cutsceneWaitResolver: (() => void) | null = null;
/**
 * Custom API calls (`invokeCustomLuaApi`) currently holding the event lock they took themselves
 * (not called from a running story). `sdk.ui.runEvent` may start a story event inside them.
 */
let customApiLockDepth = 0;
/** A story event started by `sdk.ui.runEvent` inside such an API call is running. */
let apiInlineEventRunning = false;
let preBattleBgm: string | null = null;
let preBattleBgmPending = false;
const saveSlotQueues = new Map<string, Promise<void>>();

function capturePreBattleBgm(): void {
  if (!preBattleBgmPending) {
    preBattleBgm = audioEngine.getCurrentBgm();
    preBattleBgmPending = true;
  }
}

function restorePreBattleBgm(fallbackBgm: string): void {
  if (!preBattleBgmPending) return;
  const target = preBattleBgm ?? fallbackBgm;
  preBattleBgm = null;
  preBattleBgmPending = false;
  audioEngine.playBgm(target);
}

function clearPreBattleBgmState(): void {
  preBattleBgm = null;
  preBattleBgmPending = false;
}
let nextCutsceneCmdId = 1;
const cutsceneCmdResolvers = new Map<number, () => void>();
const loadedBuiltinCache = new Map<string, ModPackage>();

/** Bumped whenever the player leaves or replaces the running game; older story scripts are stale. */
let storySessionEpoch = 0;

class StaleStorySessionError extends Error {
  constructor() {
    super('剧情所属的游戏会话已结束');
    this.name = 'StaleStorySessionError';
  }
}

/** Ends the current story session and releases scripts parked on timers so they can unwind. */
function endStorySession(): void {
  storySessionEpoch++;
  stopAllModVideos('skipped');
  const finishWait = cutsceneWaitResolver;
  cutsceneWaitResolver = null;
  finishWait?.();
  const pendingCmds = [...cutsceneCmdResolvers.values()];
  cutsceneCmdResolvers.clear();
  for (const finish of pendingCmds) finish();
}

export { yieldStoryIfBusy } from './storyYield';

/** Store setter that becomes a no-op once the session it was created in has ended. */
function createSessionSet(epoch: number): typeof useGameStore.setState {
  return ((partial: Parameters<typeof useGameStore.setState>[0]) => {
    if (epoch === storySessionEpoch) useGameStore.setState(partial);
  }) as typeof useGameStore.setState;
}

/** Makes every call on a story host/bridge throw once its session has ended, also after an await. */
function bindToStorySession<T extends object>(host: T, epoch: number): T {
  const assertLive = () => {
    if (epoch !== storySessionEpoch) throw new StaleStorySessionError();
  };
  return new Proxy(host, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        assertLive();
        countStoryUpdate();
        const out = value.apply(target, args) as unknown;
        if (!(out instanceof Promise)) return out;
        const guarded: Promise<unknown> = settleStoryResult(out).then((res: unknown) => {
          if (epoch !== storySessionEpoch) {
            // Scripts may not await this call: staleness must not become an unhandled rejection.
            guarded.catch(() => undefined);
            throw new StaleStorySessionError();
          }
          return res;
        });
        return guarded;
      };
    },
  });
}

let modExtensionBootSeq = 0;
let modExtensionBootPromise: Promise<TsModRuntime | null> | null = null;
let pendingScriptTrustResolver: ((trusted: boolean) => void) | null = null;
let pendingEnginePermissionResolver: ((choice: EnginePermissionChoice) => void) | null = null;

const SCRIPT_TRUST_STORAGE_KEY = 'jyx3_trusted_mod_scripts_v1';

/** Trust follows where the MOD was loaded from; `meta.id` is author-controlled and proves nothing. */
export function isModScriptsTrusted(mod: ModPackage, origin: ActiveModOrigin | null): boolean {
  const scriptKeys = Object.keys(mod.scripts ?? {});
  if (scriptKeys.length === 0) return true;
  if (typeof window === 'undefined') return true;
  if (origin?.sourceKind === 'builtin' || origin?.sourceKind === 'local') return true;
  try {
    const raw = localStorage.getItem(SCRIPT_TRUST_STORAGE_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[mod.meta.id] === computeScriptsContentHash(mod.scripts);
  } catch {
    return false;
  }
}

function rememberModScriptsTrusted(mod: ModPackage): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(SCRIPT_TRUST_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[mod.meta.id] = computeScriptsContentHash(mod.scripts);
    localStorage.setItem(SCRIPT_TRUST_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}
let modExtensionSourceMod: ModPackage | null = null;
const modStorageMemFallback = new Map<string, Record<string, unknown>>();
const modStorageHydrateInflight = new Map<string, Promise<void>>();
const modStorageHydratedIds = new Set<string>();

function getModStorageKey(modId: string): string {
  const safe = (modId || 'default').replace(/[^A-Za-z0-9_-]/g, '_');
  return `jyx3_mod_storage__${safe}`;
}

function readModStorageObj(modId: string): Record<string, unknown> {
  const key = getModStorageKey(modId);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      }
      return {};
    }
  } catch {
    // fallback to in-memory map
  }
  return { ...(modStorageMemFallback.get(key) ?? {}) };
}

function writeModStorageObjLocalOnly(modId: string, obj: Record<string, unknown>): void {
  const key = getModStorageKey(modId);
  modStorageMemFallback.set(key, { ...obj });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(obj));
    }
  } catch {
    // ignore storage quota errors
  }
}

function writeModStorageObj(modId: string, obj: Record<string, unknown>): void {
  writeModStorageObjLocalOnly(modId, obj);
  void writeDiskModStorage(modId, obj);
}

/**
 * Merges desktop disk `mod-storage` into `localStorage` once per MOD (deduped in-flight).
 * Existing disk keys win over stale local keys; local-only keys are backfilled to disk so
 * pre-disk data is preserved and synced to Steam Auto-Cloud.
 */
async function hydrateModStorageFromDisk(modId: string): Promise<void> {
  if (!modId || modStorageHydratedIds.has(modId)) return;
  const inflight = modStorageHydrateInflight.get(modId);
  if (inflight) return inflight;
  const promise = (async () => {
    try {
      const disk = await readDiskModStorage(modId);
      const local = readModStorageObj(modId);
      if (disk) {
        const merged: Record<string, unknown> = { ...local, ...disk };
        writeModStorageObjLocalOnly(modId, merged);
        const missingOnDisk = Object.keys(local).some((k) => !(k in disk));
        if (missingOnDisk) {
          await writeDiskModStorage(modId, merged);
        }
      } else if (Object.keys(local).length > 0) {
        await writeDiskModStorage(modId, local);
      }
      modStorageHydratedIds.add(modId);
    } finally {
      modStorageHydrateInflight.delete(modId);
    }
  })();
  modStorageHydrateInflight.set(modId, promise);
  return promise;
}

// Rebooting scripts for a new game keeps its lobby. Leaving the MOD releases
// native membership only. The authority retains any resumable match.
function releaseModLobby(mod: ModPackage, next?: ModPackage): void {
  const version = mod.network?.steamLobby;
  if (!version || (next?.meta.id === mod.meta.id && next.network?.steamLobby === version)) return;
  const scope = mod.meta.id + '/' + version;
  void getSteamLobbyTransport()?.request('release', 'POST', { scope }).catch(() => {});
}

function disposeModExtensionRuntime(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void
): void {
  modExtensionBootSeq++;
  modExtensionBootPromise = null;
  modExtensionSourceMod = null;
  const cur = get().modExtensionRuntime;
  if (cur) {
    cur.dispose();
    set({ modExtensionRuntime: null });
  }
}

function createModExtensionHostAdapter(
  get: () => GameStoreState,
  set: (
    partial:
      | Partial<GameStoreState>
      | ((state: GameStoreState) => Partial<GameStoreState> | GameStoreState)
  ) => void
): ModExtensionHostAdapter {
  const getModId = () => get().activeMod.meta.id;
  return {
    getMod: () => get().activeMod,
    getSceneId: () => get().runtime?.sceneId ?? get().activeMod.startSceneId,
    getSilver: () => get().runtime?.silver ?? 0,
    setSilver: (amount) => {
      set((s) =>
        s.runtime ? { runtime: { ...s.runtime, silver: Math.max(0, Math.round(amount)) } } : s
      );
    },
    getParty: () => get().runtime?.party ?? [],
    getRole: (roleId) => {
      const sid = String(roleId);
      const rt = get().runtime;
      if (!rt) return undefined;
      return rt.party.find((r) => r.characterId === sid) ?? rt.allRoles[sid];
    },
    updateRole: (roleId, patch) => {
      const sid = String(roleId);
      let updated = false;
      set((s) => {
        if (!s.runtime) return s;
        let inParty = false;
        const party = s.runtime.party.map((r) => {
          if (r.characterId !== sid) return r;
          inParty = true;
          updated = true;
          return { ...r, ...patch, characterId: r.characterId };
        });
        const nextAll = { ...s.runtime.allRoles };
        if (inParty) {
          const p = party.find((r) => r.characterId === sid);
          if (p) nextAll[sid] = { ...p };
        } else if (nextAll[sid]) {
          updated = true;
          nextAll[sid] = { ...nextAll[sid], ...patch, characterId: sid };
        } else {
          const def = s.activeMod.characters.find((c) => c.id === sid);
          if (def) {
            updated = true;
            nextAll[sid] = { ...createRoleInstance(def), ...patch, characterId: sid };
          }
        }
        return updated ? { runtime: { ...s.runtime, party, allRoles: nextAll } } : s;
      });
      return updated;
    },
    getInventory: () => get().runtime?.inventory ?? [],
    getItemCount: (itemId) => {
      const sid = String(itemId);
      return get().runtime?.inventory.find((i) => i.itemId === sid)?.count ?? 0;
    },
    addItem: (itemId, count, showHint = true) => {
      const sid = String(itemId);
      const moneyItemId = get().activeMod.jyx2Meta?.moneyItemId ?? '174';
      const itemDef = get().activeMod.items.find((i) => i.id === sid);
      set((s) => {
        if (!s.runtime) return s;
        let nextSilver = s.runtime.silver;
        let nextInv = s.runtime.inventory;
        if (sid === moneyItemId) {
          nextSilver = Math.max(0, nextSilver + count);
        }
        if (count > 0) {
          nextInv = addInventoryItem(nextInv, sid, count);
        } else if (count < 0) {
          nextInv = removeInventoryItem(nextInv, sid, Math.abs(count)).inventory;
        }
        return { runtime: { ...s.runtime, silver: nextSilver, inventory: nextInv } };
      });
      if (showHint && count > 0) {
        get().pushToast(tr('获得【{val}】 × {count}', { val: itemDef?.name ? tMod(itemDef.name) : tr('物品{sid}', { sid }), count }), 'success');
      } else if (showHint && count < 0) {
        get().pushToast(tr('失去【{val}】 × {num}', { val: itemDef?.name ? tMod(itemDef.name) : tr('物品{sid}', { sid }), num: Math.abs(count) }), 'info');
      }
    },
    getFlag: (k) => String(get().runtime?.flags[k] ?? ''),
    setFlag: (k, v) => {
      set((s) => {
        if (!s.runtime || s.runtime.flags[k] === v) return s;
        return { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [k]: v } } };
      });
    },
    getFlagInt: (k) => Number(get().runtime?.flags[k] ?? 0) || 0,
    setFlagInt: (k, v) => {
      const iv = Math.trunc(v);
      set((s) => {
        if (!s.runtime || s.runtime.flags[k] === iv) return s;
        return { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [k]: iv } } };
      });
    },
    getModData: (k) => get().runtime?.modData?.[k],
    setModData: (k, v) => {
      set((s) => {
        if (!s.runtime) return s;
        const nextData = { ...(s.runtime.modData ?? {}) };
        if (v === undefined || v === null) {
          delete nextData[k];
        } else {
          nextData[k] = v;
        }
        return { runtime: { ...s.runtime, modData: nextData } };
      });
    },
    appendLog: (text) => {
      if (!text) return;
      set((s) =>
        s.runtime
          ? { runtime: { ...s.runtime, questLog: [...s.runtime.questLog, text].slice(-120) } }
          : s
      );
    },
    getLogs: () => get().runtime?.questLog ?? [],
    toast: (msg, tone = 'info') => get().pushToast(msg, tone),
    autoSave: () => {
      void get()
        .saveToSlot('autosave', '自动存档')
        .catch((err) => {
          console.warn('[save] autosave failed:', err);
        });
    },
    teleport: (sceneId, opts) => {
      get().teleportToScene(sceneId, true, {
        source: opts?.source ?? 'mod',
        spawn: opts?.spawn,
        pos: opts?.pos,
      });
    },
    getPlayerPos: () => {
      const p = get().runtime?.playerPos;
      return p ? { x: p.x, y: p.y, z: p.z, rotY: p.rotY } : null;
    },
    getWorldBoat: () => {
      const b = get().runtime?.worldBoat;
      return b ? { ...b } : null;
    },
    setWorldBoat: (patch) => {
      const rt = get().runtime;
      if (!rt) return;
      if (patch === null) {
        const { worldBoat: _drop, ...rest } = rt;
        set({ runtime: rest });
        return;
      }
      const prev = rt.worldBoat ?? { x: 0, y: 0, z: 0, rotY: 0, onBoat: false, areaMask: 0 };
      const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
      get().setWorldBoatState({
        x: num(patch.x, prev.x),
        y: num(patch.y, prev.y),
        z: num(patch.z, prev.z),
        rotY: num(patch.rotY, prev.rotY),
        onBoat: typeof patch.onBoat === 'boolean' ? patch.onBoat : prev.onBoat,
        areaMask: Math.trunc(num(patch.areaMask, prev.areaMask)),
      });
    },
    setPartyOrder: (ids) => {
      const rt = get().runtime;
      if (!rt) return false;
      set({ runtime: { ...rt, party: reorderParty(rt.party, ids) } });
      return true;
    },
    setSceneObjectVisible: (objPath, visible, sceneId) => {
      const targetSc = sceneId ?? get().runtime?.sceneId;
      if (!targetSc) return;
      set((s) =>
        s.runtime
          ? {
              runtime: {
                ...s.runtime,
                ...setSceneObjectVisible(s.activeMod, s.runtime, targetSc, objPath, visible),
              },
            }
          : s
      );
    },
    startNpcBehavior: (npcId) => {
      set((s) => ({
        cutsceneQueue: [
          ...s.cutsceneQueue,
          { id: nextCutsceneCmdId++, type: 'npc_behavior', npcId, npcAction: 'start' },
        ],
      }));
    },
    stopNpcBehavior: (npcId) => {
      set((s) => ({
        cutsceneQueue: [
          ...s.cutsceneQueue,
          { id: nextCutsceneCmdId++, type: 'npc_behavior', npcId, npcAction: 'stop' },
        ],
      }));
    },
    moveNpcTo: (npcId, pos, opts) => {
      set((s) => ({
        cutsceneQueue: [
          ...s.cutsceneQueue,
          {
            id: nextCutsceneCmdId++,
            type: 'npc_behavior',
            npcId,
            npcAction: 'moveTo',
            npcPos: pos,
            npcRotY: opts?.rotY,
            speed: opts?.speed,
            npcMoveAnim: opts?.moveAnimation,
            npcArriveAnim: opts?.arriveAnimation,
          },
        ],
      }));
    },

    // Live battle runtime helpers (fallback when called outside synchronous battle hooks)
    isInBattle: () => Boolean(get().battle && get().battle?.status === 'ongoing'),
    isAutoBattle: () => Boolean(get().autoBattle),
    getBattleUnits: () => get().battle?.units ?? [],
    getBattleState: () => get().battle ?? null,
    getBattleUnit: (uid) => get().battle?.units.find((u) => u.unitId === uid),
    getBattleUnitByRole: (rid) => get().battle?.units.find((u) => u.role.characterId === String(rid)),
    getUnitBuff: (uid, bid) =>
      get().battle?.units.find((u) => u.unitId === uid)?.buffs?.[bid] ?? 0,
    getUnitBuffs: (uid) => ({
      ...(get().battle?.units.find((u) => u.unitId === uid)?.buffs ?? {}),
    }),
    setUnitBuff: (uid, bid, stacks) => {
      let result = 0;
      set((s) => {
        if (!s.battle) return s;
        const units = s.battle.units.map((u) => {
          if (u.unitId !== uid) return u;
          const buffs = { ...(u.buffs ?? {}) };
          if (stacks <= 0) {
            delete buffs[bid];
            result = 0;
          } else {
            buffs[bid] = stacks;
            result = stacks;
          }
          return withUnitBuffs(u, buffs);
        });
        return { battle: { ...s.battle, units } };
      });
      return result;
    },
    addUnitBuff: (uid, bid, delta) => {
      let result = 0;
      set((s) => {
        if (!s.battle) return s;
        const units = s.battle.units.map((u) => {
          if (u.unitId !== uid) return u;
          const buffs = { ...(u.buffs ?? {}) };
          const next = (buffs[bid] ?? 0) + delta;
          if (next <= 0) {
            delete buffs[bid];
            result = 0;
          } else {
            buffs[bid] = next;
            result = next;
          }
          return withUnitBuffs(u, buffs);
        });
        return { battle: { ...s.battle, units } };
      });
      return result;
    },
    removeUnitBuff: (uid, bid) => {
      set((s) => {
        if (!s.battle) return s;
        const units = s.battle.units.map((u) => {
          if (u.unitId !== uid || !u.buffs) return u;
          const buffs = { ...u.buffs };
          delete buffs[bid];
          return withUnitBuffs(u, buffs);
        });
        return { battle: { ...s.battle, units } };
      });
    },
    clearUnitBuffs: (uid, prefix) => {
      set((s) => {
        if (!s.battle) return s;
        const units = s.battle.units.map((u) => {
          if (u.unitId !== uid || !u.buffs) return u;
          if (!prefix) return withUnitBuffs(u, {});
          const buffs: Record<string, number> = {};
          for (const [k, v] of Object.entries(u.buffs)) {
            if (!k.startsWith(prefix)) buffs[k] = v;
          }
          return withUnitBuffs(u, buffs);
        });
        return { battle: { ...s.battle, units } };
      });
    },
    editBattleUnit: (uid, edit) => {
      let result: ReturnType<typeof edit> | undefined;
      set((s) => {
        if (!s.battle) return s;
        const units = s.battle.units.map((u) => {
          if (u.unitId !== uid) return u;
          const copy: BattleUnit = {
            ...u,
            ...(u.buffs ? { buffs: { ...u.buffs } } : {}),
            ...(u.buffTurns ? { buffTurns: { ...u.buffTurns } } : {}),
          };
          result = edit(copy);
          return copy;
        });
        return { battle: { ...s.battle, units } };
      });
      return result;
    },
    getUnitTag: (uid, key) =>
      get().battle?.units.find((u) => u.unitId === uid)?.tags?.[key],
    setUnitTag: (uid, key, val) => {
      set((s) => {
        if (!s.battle) return s;
        const units = s.battle.units.map((u) => {
          if (u.unitId !== uid) return u;
          const tags = { ...(u.tags ?? {}) };
          if (val === undefined || val === null) delete tags[key];
          else tags[key] = val;
          return { ...u, tags: Object.keys(tags).length > 0 ? tags : undefined };
        });
        return { battle: { ...s.battle, units } };
      });
    },
    spawnBattleUnit: (opts) => {
      const b = get().battle;
      if (!b) return null;
      const next = { ...b, units: [...b.units], turnOrder: [...b.turnOrder] };
      const unit = spawnBattleUnitInState(get().activeMod, next, opts);
      if (unit) set({ battle: next });
      return unit;
    },
    setUnitTeam: (uid, team) => {
      const b = get().battle;
      if (!b) return false;
      const next = { ...b, units: b.units.map((u) => (u.unitId === uid ? { ...u } : u)) };
      const ok = setBattleUnitTeam(next, uid, team);
      if (ok) set({ battle: next });
      return ok;
    },
    getBattleSpeed: () => get().battleSpeed,
    setBattleSpeed: (scale) => get().setBattleSpeed(scale),
    setBattleSpeedSteps: (steps) => set({ battleSpeedSteps: steps && steps.length > 0 ? steps : null }),
    queueExtraTurn: (uid) => {
      const b = get().battle;
      if (!b || !b.units.some((u) => u.unitId === uid && u.alive)) return false;
      set({ battle: { ...b, extraTurnQueue: [...(b.extraTurnQueue ?? []), uid] } });
      return true;
    },
    addBattlePopup: (col, row, text, tone = 'info') => {
      set((s) =>
        s.battle
          ? {
              battle: {
                ...s.battle,
                lastPopups: [
                  ...s.battle.lastPopups,
                  { id: `mod_p_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, col, row, text, tone },
                ],
              },
            }
          : s
      );
    },
    updateBattleUnit: (uid, patch) => {
      const battle = get().battle;
      if (!battle?.units.some((u) => u.unitId === uid)) return false;
      const mod = get().activeMod;
      const hooks = get().modExtensionRuntime;
      const units = battle.units.map((u) => {
        if (u.unitId !== uid) return u;
        const next = { ...u, role: { ...u.role, skills: u.role.skills.map((s) => ({ ...s })) } };
        applyBattleUnitPatch(next, patch, mod, hooks);
        return next;
      });
      set({ battle: { ...battle, units } });
      return true;
    },
    setBattleAmbientVfx: (ids) => {
      set((s) => (s.battle ? { battle: { ...s.battle, ambientVfx: ids } } : s));
    },
    addBattleLog: (text) => {
      set((s) =>
        s.battle ? { battle: { ...s.battle, logs: [...s.battle.logs, text].slice(-40) } } : s
      );
    },

    // Cross-save MOD persistent storage
    storageGet: (key) => readModStorageObj(getModId())[key],
    storageSet: (key, value) => {
      const obj = readModStorageObj(getModId());
      obj[key] = value;
      writeModStorageObj(getModId(), obj);
    },
    storageRemove: (key) => {
      const obj = readModStorageObj(getModId());
      delete obj[key];
      writeModStorageObj(getModId(), obj);
    },
    storageKeys: () => Object.keys(readModStorageObj(getModId())),
    storageClear: () => {
      writeModStorageObj(getModId(), {});
    },
    steamLobbyTransport: getSteamLobbyTransport(),

    // Declarative custom MOD UI panels
    openCustomPanel: (panelId, params) => get().openCustomPanel(panelId, params),
    closeCustomPanel: (panelId, result) => {
      get().closeCustomPanel(panelId, result);
    },
    setBattleVfxEnabled: (enabled) => {
      setBattleVfxEnabledForMod(getModId(), enabled);
    },
    isBattleVfxEnabled: () => isBattleVfxEnabledForMod(getModId()),
    inspectBattleUnit: (unitId) => {
      const battle = get().battle;
      if (!battle || (unitId !== null && !battle.units.some((u) => u.unitId === unitId && u.alive))) return false;
      set({ battleInspectRequest: { unitId, seq: (get().battleInspectRequest?.seq ?? 0) + 1 } });
      return true;
    },
    playVideo: (path, opts) => playModVideo(path, opts),
    startNewGame: (opts) => get().appMode === 'title' && requestNewGameFromTitle(opts?.params),
    getSaveSlotIds: () => filterSavesForMod(get().saves, get().activeMod.meta.id).map((s) => s.slotId),
    getLaunchInfo: () => {
      const fromEditor = Boolean(get().returnToEditorAfterTest);
      const sourceKind = get().activeModOrigin?.sourceKind ?? 'unknown';
      const isLocal =
        fromEditor || sourceKind === 'local' || sourceKind === 'local-dir' || sourceKind === 'inline-json';
      return { fromEditor, sourceKind, isLocal };
    },
    setSceneWeather: (weather) =>
      set({ sceneWeather: weather ? { modId: get().activeMod.meta.id, weather } : null }),
    getSceneWeather: () => {
      const w = get().sceneWeather;
      return w && w.modId === get().activeMod.meta.id ? { ...w.weather } : null;
    },
    refreshCustomPanel: () => {
      get().refreshCustomPanel();
    },
    getOpenCustomPanelId: () => get().activeCustomPanel?.panelId ?? null,
    openShop: (shopId) => get().openShopById(shopId),
    openBag: (opts) => get().openBag(opts),
    copyText: (text) => copyTextToClipboard(text),
    openExternalUrl: (url) => openExternalUrlNative(url),
    netFetch: isTauriRuntime() ? (createAiFetch(20_000) as unknown as typeof fetch) : undefined,
    runEvent: async (eventId, opts) => {
      if (!get().runtime || !eventId) return false;
      const ctx = opts?.useItemId ? { useItemId: opts.useItemId } : {};
      if (!get().isEventRunning) {
        await get().runEventById(eventId, ctx);
        return true;
      }
      // The lock belongs to the custom API calling us (no story running): run the event in it.
      if (customApiLockDepth <= 0 || apiInlineEventRunning) return false;
      const epoch = storySessionEpoch;
      apiInlineEventRunning = true;
      set({ isEventRunning: false });
      try {
        await get().runEventById(eventId, ctx);
      } finally {
        apiInlineEventRunning = false;
        if (epoch === storySessionEpoch && customApiLockDepth > 0) set({ isEventRunning: true });
      }
      return true;
    },

    // MOD Audio playback (`jyx3.audio.*`)
    playAudioClip: (path, opts) => {
      audioEngine.playClip(path, opts);
    },
    playAudioSfx: (kind) => {
      audioEngine.playSfx(kind);
    },
    playAudioWave: (waveId) => {
      audioEngine.playWave(waveId);
    },
    playAudioBgm: (track) => {
      audioEngine.playBgm(track);
    },
    playAudioSynth: (steps, volume) => {
      audioEngine.playSynth(steps, volume);
    },
    playAudioVoice: (path, opts) => {
      audioEngine.playVoice(path, opts);
    },
    stopAudioVoice: () => {
      audioEngine.stopVoice();
    },
    playAudioAmbient: (path, opts) => {
      audioEngine.playAmbient(path, opts);
    },
    stopAudioAmbient: (channel) => {
      audioEngine.stopAmbient(channel);
    },

    // Optional external media packs (`jyx3.mediaPacks.*`)
    mediaPackList: () => listModMediaPacks(get().activeMod.meta.id),
    mediaPackHas: (packId) => hasModMediaPack(get().activeMod.meta.id, packId),
    mediaPackListFiles: (packId) => listModMediaPackFiles(get().activeMod.meta.id, packId),
    mediaPackImport: (packId, opts) => importModMediaPack(get().activeMod.meta.id, packId, opts),
    mediaPackRemove: (packId) => removeModMediaPack(get().activeMod.meta.id, packId),
  };
}

async function ensureModExtensionRuntime(
  get: () => GameStoreState,
  set: (
    partial:
      | Partial<GameStoreState>
      | ((state: GameStoreState) => Partial<GameStoreState> | GameStoreState)
  ) => void,
  opts?: { force?: boolean; onlyIfCoreScripts?: boolean; onReady?: (rt: TsModRuntime) => void }
): Promise<TsModRuntime | null> {
  const mod = get().activeMod;
  setActiveMediaPackModId(mod.meta.id);
  const hasEntry = resolveModEntryScriptKey(mod) !== null;
  if (opts?.onlyIfCoreScripts && !hasEntry) {
    if (opts.force) {
      disposeModExtensionRuntime(get, set);
    }
    return null;
  }

  if (!opts?.force) {
    const existing = get().modExtensionRuntime;
    if (existing && !existing.isDisposed() && modExtensionSourceMod === mod) {
      opts?.onReady?.(existing);
      return existing;
    }
    if (modExtensionBootPromise && modExtensionSourceMod === mod) {
      const rt = await modExtensionBootPromise;
      if (rt && !rt.isDisposed()) opts?.onReady?.(rt);
      return rt;
    }
  }

  // Engine permission gate (docs/ENGINE_MOD_PERMISSION_DESIGN.md §4, platform table §11.2)
  const grantedPermissions: string[] = [];
  let scriptsApproved = false;
  if (hasEnginePermission(mod.meta.permissions) && Object.keys(mod.scripts ?? {}).length > 0) {
    const origin = get().activeModOrigin;
    const decision = decideEnginePermission({
      platform: getRuntimePlatform(),
      source: resolveModTrustSource(origin),
      allowOnlineEngineMods: get().allowOnlineEngineMods,
    });
    if (decision === 'auto' || (decision === 'prompt' && isEngineTrusted(mod))) {
      grantedPermissions.push('engine');
      scriptsApproved = true;
    } else {
      const choice = await new Promise<EnginePermissionChoice>((resolve) => {
        pendingEnginePermissionResolver = resolve;
        set({
          pendingEnginePermission: {
            modId: mod.meta.id,
            modName: mod.meta.name,
            author: mod.meta.author,
            sourceName: origin?.sourceName,
            scriptCount: Object.keys(mod.scripts ?? {}).length,
            scriptHash: computeScriptsContentHash(mod.scripts),
            engineApi: mod.meta.engineApi,
            engineApiVersion: ENGINE_API_VERSION,
            apiCompatible: satisfiesEngineApi(mod.meta.engineApi),
            decision,
          },
        });
      });
      if (choice === 'deny') {
        get().pushToast(tr('已阻止 MOD「{name}」的脚本执行', { name: mod.meta.name }), 'info');
        return null;
      }
      if (choice === 'grant' && decision === 'prompt') {
        rememberEngineTrust(mod);
        grantedPermissions.push('engine');
      } else {
        get().pushToast(tr('MOD「{name}」以普通权限运行，依赖引擎权限的功能将不可用', { name: mod.meta.name }), 'warn');
      }
      // Answering the engine dialog (grant or standard) is also consent to run the scripts.
      rememberModScriptsTrusted(mod);
      scriptsApproved = true;
    }
  }

  // External MOD trust consent gate (Scheme A security guard)
  if (!scriptsApproved && !isModScriptsTrusted(mod, get().activeModOrigin)) {
    const scriptCount = Object.keys(mod.scripts ?? {}).length;
    const scriptHash = computeScriptsContentHash(mod.scripts);
    const trusted = await new Promise<boolean>((resolve) => {
      pendingScriptTrustResolver = resolve;
      set({
        pendingScriptTrust: {
          modId: mod.meta.id,
          modName: mod.meta.name,
          scriptCount,
          scriptHash,
        },
      });
    });
    if (!trusted) {
      get().pushToast(tr('已阻止未信任外部 MOD「{name}」的脚本执行', { name: mod.meta.name }), 'info');
      return null;
    }
    rememberModScriptsTrusted(mod);
  }

  const prev = get().modExtensionRuntime;
  if (prev) {
    prev.dispose();
    set({ modExtensionRuntime: null });
  }
  const seq = ++modExtensionBootSeq;
  modExtensionSourceMod = mod;

  const bootPromise = (async () => {
    try {
      await hydrateModStorageFromDisk(mod.meta.id);
      const rt = await TsModRuntime.create(mod, createModExtensionHostAdapter(get, set), {
        grantedPermissions,
        engineHost: grantedPermissions.includes('engine') ? createEngineHostBindings(useGameStore) : undefined,
      });
      if (seq !== modExtensionBootSeq) {
        rt.dispose();
        return null;
      }
      set((s) => ({ modExtensionRuntime: rt, modStorageRev: s.modStorageRev + 1 }));
      const errs = rt.getLoadErrors();
      if (errs.length > 0) {
        get().pushToast(
          tr('核心扩展加载存在 {errsCount} 个错误（可在“脚本”编辑器查看）: {message}', { errsCount: errs.length, message: errs[0].message }),
          'warn'
        );
      }
      opts?.onReady?.(rt);
      return rt;
    } catch (err) {
      if (seq === modExtensionBootSeq) {
        get().pushToast(tr('初始化 MOD TypeScript 运行时失败: {message}', { message: (err as Error).message }), 'warn');
      }
      return null;
    }
  })();

  modExtensionBootPromise = bootPromise;
  return bootPromise;
}

function getBattleTurnKey(battle: BattleState): string {
  return `${battle.sessionId ?? 0}:${battle.turnSeq ?? 1}:${battle.turnOrder[0] ?? ''}`;
}

function clearPendingAiSchedule(): void {
  if (!pendingAiSchedule) return;
  clearTimeout(pendingAiSchedule.timer);
  activeBattleTimers.delete(pendingAiSchedule.timer);
  pendingAiSchedule = null;
}

function clearBattleTimers(): void {
  const interrupt = interruptReplay;
  interruptReplay = null;
  interrupt?.();
  clearPendingAiSchedule();
  for (const timer of activeBattleTimers) {
    clearTimeout(timer);
  }
  activeBattleTimers.clear();
  scheduledAdvanceTurnKey = null;
  aiTurnInFlightKey = null;
  aiCustomRedecide = { key: '', count: 0 };
  battleTurnPhase = 'idle';
}

function scheduleBattleTimeout(sessionId: number, delayMs: number, fn: () => void): void {
  const timer = setTimeout(() => {
    activeBattleTimers.delete(timer);
    if (activeBattleSessionId !== sessionId) return;
    fn();
  }, delayMs);
  activeBattleTimers.add(timer);
}

function computeSkillTiming(
  skillDef: ModPackage['skills'][number] | undefined,
  battleSpeed: number
): {
  speedFactor: number;
  behitDelayMs: number;
  durationMs: number;
  skillNameDelayMs: number;
} {
  const speedFactor = battleSpeedFactor(battleSpeed);
  const behitSec = skillDef?.behitDelay ?? 0.45;
  const durSec = Math.max(behitSec, skillDef?.animationDelay ?? 0, skillDef?.duration || behitSec + 0.65);
  return {
    speedFactor,
    behitDelayMs: Math.round(behitSec * 1000 * speedFactor),
    durationMs: Math.round(durSec * 1000 * speedFactor),
    skillNameDelayMs: Math.round(Math.min(0.5, Math.max(0.08, behitSec - 0.15)) * 1000 * speedFactor),
  };
}

function resolveFallbackBgm(mod: ModPackage, scene?: SceneDef | null): string {
  if (scene?.bgmId && scene.bgmId !== '-1') return scene.bgmId;
  return mod.jyx2Meta?.titleMusicId ?? '16';
}

function applySceneEntryBgm(mod: ModPackage, scene?: SceneDef | null): void {
  audioEngine.setMusicPrefix(resolveModMusicPrefix(mod));
  if (scene?.bgmId && scene.bgmId !== '-1') {
    audioEngine.playBgm(scene.bgmId);
  } else if (!scene?.bgmId || !audioEngine.getCurrentBgm()) {
    audioEngine.playBgm(mod.jyx2Meta?.titleMusicId ?? '16');
  }
}

function applyTransitionBgm(
  prevScene: SceneDef | undefined,
  nextScene: SceneDef,
  runtime: GameRuntimeState
): void {
  const leaveTrack = prevScene ? runtime.leaveMusicOverride[prevScene.id] ?? prevScene.outMusicId : undefined;
  if (leaveTrack && leaveTrack !== '-1') {
    audioEngine.playBgm(leaveTrack);
    return;
  }
  if (nextScene.bgmId && nextScene.bgmId !== '-1') {
    audioEngine.playBgm(nextScene.bgmId);
  }
}

function checkPortalCanEnter(
  nextScene: SceneDef,
  enterCondition: number | undefined,
  runtime: GameRuntimeState,
  pushToast: (text: string, tone?: 'info' | 'success' | 'warn') => void
): boolean {
  const block = sceneEntryBlock(nextScene, enterCondition, runtime);
  if (block === 'locked') {
    pushToast(tr('尚不知此地去向，可往各客栈向店小二打听江湖风声。'), 'warn');
    return false;
  }
  if (block === 'qinggong') {
    pushToast(tr('山崖陡峭，需要队中有人轻功 ≥ 75 方可攀登！'), 'warn');
    return false;
  }
  return true;
}

const WEI_INN_IDS = ['1', '3', '40', '60', '61'];

/**
 * Pure helper computing a roaming shopkeeper relocation patch (matches original
 * `Jyx2Console.TransportWei`). Returns `null` when the merchant is not currently present in this
 * inn or has not yet finished his initial greeting event (still on pre-shop event like `lua:937`).
 */
export function computeTransportWeiPatch(
  mod: Pick<ModPackage, 'scenes' | 'shops' | 'scripts'>,
  runtime: Pick<GameRuntimeState, 'sceneId' | 'sceneObjectStates' | 'eventOverrides' | 'hiddenEntities'>,
  pickIndex?: (len: number) => number
): {
  nextInnId: string;
  nextInnName: string;
  sceneObjectStates: Record<string, boolean>;
  eventOverrides: Record<
    string,
    { interactiveEventId?: string; useItemEventId?: string; enterEventId?: string; visible?: boolean }
  >;
  hiddenEntities: string[];
} | null {
  const merchantEventId = resolveRoamingMerchantEventId(mod);
  const normalizeWeiEventRef = (v?: string) =>
    (v ?? '').replace(/^(?:lua:|ts:)/, '').replace(/^events\//, '');
  const NODE = 'Dynamic/韦小宝';
  const NODE_ALT = 'Dynamic/weixiaobao';

  const shopInnIds = (mod.shops ?? [])
    .filter((sh) => sh.triggerEventId !== undefined && Number.isInteger(Number(sh.triggerEventId)) && Number(sh.triggerEventId) >= 0)
    .map((sh) => sh.id);
  const innIds = shopInnIds.length > 0 ? Array.from(new Set(shopInnIds)) : WEI_INN_IDS;

  const spotIn = (sceneId: string) => {
    const scene = mod.scenes.find((s) => s.id === sceneId);
    if (!scene) return null;
    const shop = mod.shops?.find((sh) => sh.id === sceneId);
    const slot = shop?.triggerEventId !== undefined ? Number(shop.triggerEventId) : undefined;
    const npc =
      (slot !== undefined && Number.isInteger(slot) && slot >= 0
        ? scene.npcs.find((n) => n.eventIndex === slot)
        : undefined) ??
      scene.npcs.find(
        (n) =>
          n.eventIndex !== undefined &&
          n.targetNodePaths?.some((p) => {
            const clean = p.replace(/^Level\//, '');
            return clean === NODE || clean === NODE_ALT;
          })
      );
    return npc && npc.eventIndex !== undefined
      ? { scene, npc, key: getOverrideKey(sceneId, npc.eventIndex) }
      : null;
  };

  const here = spotIn(runtime.sceneId);
  if (!here) return null;
  const shown =
    runtime.sceneObjectStates[`${here.scene.id}:${NODE}`] ??
    runtime.sceneObjectStates[`${here.scene.id}:${NODE_ALT}`] ??
    !here.npc.hiddenByDefault;
  const event = runtime.eventOverrides[here.key]?.interactiveEventId ?? here.npc.eventId;
  if (!shown || normalizeWeiEventRef(event) !== normalizeWeiEventRef(merchantEventId)) return null;

  const others = innIds.filter((id) => id !== here.scene.id).flatMap((id) => spotIn(id) ?? []);
  if (!others.length) return null;
  const idx = pickIndex ? Math.max(0, Math.min(others.length - 1, pickIndex(others.length))) : Math.floor(Math.random() * others.length);
  const next = others[idx];

  const nextStates = { ...runtime.sceneObjectStates };
  const nextOverrides = { ...runtime.eventOverrides };
  const nextHidden = new Set(runtime.hiddenEntities);

  const allSpots = innIds.flatMap((id) => spotIn(id) ?? []);
  for (const spot of allSpots) {
    const isTarget = spot.scene.id === next.scene.id;
    nextStates[`${spot.scene.id}:${NODE}`] = isTarget;
    nextStates[`${spot.scene.id}:${NODE_ALT}`] = isTarget;
    for (const p of spot.npc.targetNodePaths ?? []) {
      const clean = p.replace(/^Level\//, '');
      nextStates[`${spot.scene.id}:${clean}`] = isTarget;
    }
    nextOverrides[spot.key] = {
      ...nextOverrides[spot.key],
      interactiveEventId: isTarget ? merchantEventId : '-1',
      useItemEventId: '-1',
      enterEventId: '-1',
    };
    if (isTarget) {
      nextHidden.delete(spot.npc.id);
      nextHidden.add(`show:${spot.npc.id}`);
    } else {
      nextHidden.delete(`show:${spot.npc.id}`);
      nextHidden.add(spot.npc.id);
    }
  }

  return {
    nextInnId: next.scene.id,
    nextInnName: tr(next.scene.name),
    sceneObjectStates: nextStates,
    eventOverrides: nextOverrides,
    hiddenEntities: Array.from(nextHidden),
  };
}

/**
 * Console `transportwei`: after the player has talked to 韦小宝 here, he moves to a random other inn
 * (his event there becomes the shop, 938). Returns that inn's name, or `null` when he can't move.
 */
function moveWeiToAnotherInn(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void
): string | null {
  const { runtime, activeMod } = get();
  if (!runtime) return null;
  const patch = computeTransportWeiPatch(activeMod, runtime);
  if (!patch) return null;
  set({
    runtime: {
      ...runtime,
      sceneObjectStates: patch.sceneObjectStates,
      eventOverrides: patch.eventOverrides,
      hiddenEntities: patch.hiddenEntities,
    },
  });
  return patch.nextInnName;
}

function cloneMod(mod: ModPackage): ModPackage {
  const out = JSON.parse(JSON.stringify(mod)) as ModPackage;
  // Builtin / cached packages skip the schema; pre-2.0.10 data still has string sexes.
  for (const c of out.characters ?? []) c.sex = normalizeSex(c.sex);
  return out;
}

function getOverrideKey(sceneId: string, eventIndex: number): string {
  return `${sceneId}:${eventIndex}`;
}

function parseLegacyEventId(value: string | undefined): number {
  if (!value || value === '-1' || value === 'lua:-1' || value === '-2' || value === 'lua:-2') {
    return -1;
  }
  const raw = value.startsWith('lua:') ? value.slice(4) : value;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : -1;
}

function formatLegacyEventId(value: number): string {
  return value >= 0 ? `lua:${value}` : '-1';
}

function findSceneEventDefaults(
  scene: SceneDef | undefined,
  eventIndex: number
): { interactive: string; useItem: string; enter: string } {
  const npc = scene?.npcs.find((n) => n.eventIndex === eventIndex);
  const chest = scene?.chests.find((c) => c.eventIndex === eventIndex);
  const trigger = scene?.triggers.find((t) => t.eventIndex === eventIndex);
  return {
    interactive: npc?.eventId ?? chest?.eventId ?? '-1',
    useItem: npc?.useItemEventId ?? chest?.useItemEventId ?? '-1',
    // A scene trigger's eventId is its enter event (it fires as `ov.enterEventId ?? trig.eventId`).
    enter: npc?.enterEventId ?? chest?.enterEventId ?? trigger?.eventId ?? '-1',
  };
}

function sceneHasEvent(scene: SceneDef | undefined, eventIndex: number): boolean {
  return Boolean(
    scene?.npcs.some((n) => n.eventIndex === eventIndex) ||
      scene?.chests.some((c) => c.eventIndex === eventIndex) ||
      scene?.triggers.some((t) => t.eventIndex === eventIndex)
  );
}

function addLegacyEventDelta(current: number, delta: number): number {
  if (delta === -2) return current;
  if (delta >= 0) return current + delta;
  return -1;
}

/** Normalizes a `{ allow, hidden, reason }` hook answer (anything malformed keeps `fallback`). */
function normalizeGate(
  raw: unknown,
  fallback: { allow: boolean; hidden?: boolean; reason?: string }
): { allow: boolean; hidden?: boolean; reason?: string } {
  if (!raw || typeof raw !== 'object') return fallback;
  const o = raw as { allow?: unknown; hidden?: unknown; reason?: unknown };
  return {
    allow: o.allow !== false,
    ...(o.hidden === true ? { hidden: true } : {}),
    ...(typeof o.reason === 'string' && o.reason ? { reason: o.reason } : {}),
  };
}

/**
 * Named arrival point for `sdk.state.teleport(id, { spawn })`: a portal (any scene) leading into
 * `scene` whose id / label / nodePath matches and has a `targetSpawn`, else a trigger / NPC / prop
 * of `scene` with that id or name.
 */
function resolveNamedSpawn(
  mod: ModPackage,
  scene: SceneDef,
  name: string
): { x: number; y: number; z: number; rotY: number } | null {
  const key = String(name).trim();
  if (!key) return null;
  for (const src of mod.scenes) {
    const portal = src.portals.find(
      (p) => p.targetSceneId === scene.id && p.targetSpawn && (p.id === key || p.label === key || p.nodePath === key)
    );
    if (portal?.targetSpawn) return { ...portal.targetSpawn, rotY: portal.targetSpawn.rotY ?? 0 };
  }
  const point =
    scene.triggers.find((t) => t.id === key || t.name === key)?.position ??
    scene.npcs.find((n) => n.id === key || n.displayName === key)?.position ??
    scene.props.find((p) => p.id === key || p.name === key)?.position;
  return point ? { x: point.x, y: point.y, z: point.z, rotY: scene.spawnPoint.rotY ?? 0 } : null;
}

/**
 * True when the world-map position saved on entering a sub scene (`lastWorldPos`) was taken at the
 * world portal leading into `subSceneId`, so leaving that scene may return the player there.
 * A position saved at another entrance (the sub scene was reached by a story warp, carriage, ...)
 * must not be reused: on dense maps neighbouring entrances are only a few units apart, so the
 * player would come out of the wrong building. Then the exit portal's `targetSpawn` is used.
 */
function isSavedWorldPosAtPortal(
  worldScene: SceneDef,
  subSceneId: string | undefined,
  saved: { x: number; z: number } | undefined
): boolean {
  if (!saved || !subSceneId) return false;
  let nearest: { targetSceneId: string; dist: number } | null = null;
  let own = Infinity;
  for (const p of worldScene.portals) {
    const dist = Math.hypot(saved.x - p.position.x, saved.z - p.position.z);
    if (p.targetSceneId === subSceneId) own = Math.min(own, dist - (p.radius ?? 2.6));
    if (!nearest || dist < nearest.dist) nearest = { targetSceneId: p.targetSceneId, dist };
  }
  return own <= 3 && nearest?.targetSceneId === subSceneId;
}

function resolveSubSceneEntranceSpawn(
  scene: SceneDef,
  isStartScene: boolean,
  worldMapScene?: SceneDef
): { x: number; y: number; z: number; rotY: number } {
  if (isStartScene) {
    const worldPortal = worldMapScene?.portals.find((p) => p.targetSceneId === scene.id);
    if (worldPortal?.targetSpawn) {
      return { ...worldPortal.targetSpawn };
    }
    const leavePortal = scene.portals.find((p) => p.label.includes('离开')) ?? scene.portals[0];
    if (leavePortal) {
      const inwardRotY = Math.atan2(-leavePortal.position.x, -leavePortal.position.z);
      return {
        x: leavePortal.position.x,
        y: leavePortal.position.y,
        z: leavePortal.position.z,
        rotY: Number.isFinite(inwardRotY) ? inwardRotY : Math.PI,
      };
    }
  }
  return { ...scene.spawnPoint };
}

// ---- Debug console built-ins (after JYX2 `Jyx2Console`) ----
// MOD commands (`sdk.console.register` / `console.onCommand`) run first; these are the engine fallbacks.

/** Numeric role fields the `attr` command may set (aliases in Chinese for JYX2 players). */
const CONSOLE_ROLE_ATTRS: Record<string, keyof RoleInstance> = {
  hp: 'hp', 生命: 'hp', maxhp: 'maxHp', 生命上限: 'maxHp',
  mp: 'mp', 内力: 'mp', maxmp: 'maxMp', 内力上限: 'maxMp',
  attack: 'attack', 攻击: 'attack', defence: 'defence', defense: 'defence', 防御: 'defence',
  qinggong: 'qinggong', speed: 'qinggong', 轻功: 'qinggong', iq: 'iq', 资质: 'iq',
  heal: 'heal', 医疗: 'heal', usepoison: 'usePoison', 用毒: 'usePoison',
  depoison: 'dePoison', 解毒: 'dePoison', antipoison: 'antiPoison', 抗毒: 'antiPoison',
  quanzhang: 'quanzhang', 拳掌: 'quanzhang', yujian: 'yujian', 御剑: 'yujian',
  shuadao: 'shuadao', 耍刀: 'shuadao', qimen: 'qimen', 奇门: 'qimen', anqi: 'anqi', 暗器: 'anqi',
  wuxuechangshi: 'wuxuechangshi', 武学常识: 'wuxuechangshi', pinde: 'pinde', 品德: 'pinde',
  shengwang: 'shengwang', 声望: 'shengwang', attackpoison: 'attackPoison', 攻击带毒: 'attackPoison',
  tili: 'tili', 体力: 'tili', hurt: 'hurt', 受伤: 'hurt', poison: 'poison', 中毒: 'poison',
  exp: 'exp', 经验: 'exp', level: 'level', 等级: 'level',
};

/** Built-in console command list (MOD commands are appended by `help`). */
export const debugConsoleHelp = () =>
  tr('tp <场景> | event <事件> | battle <战斗> | item <物品> [数量] | silver <数量> | attr [角色] <属性> <值> | levelup [角色] [次数] | exp [角色] <数量> | learn [角色] <武功> | heal | win | whosyourdad [0|1] | quickbattle [0|1] | zuoyouhubo [0|1] | eventlog [0|1] | transportwei | openall | help');

export interface EventTraceEntry {
  id: string;
  scriptKey?: string;
  exportName?: string;
  eventIndex?: number;
  sceneId?: string;
  kind: 'script' | 'eventGraph' | 'api' | 'subscript';
}

function appendEventTraceLog(
  set: (partial: Partial<GameStoreState> | ((s: GameStoreState) => Partial<GameStoreState>)) => void,
  get: () => GameStoreState,
  phase: 'start' | 'end',
  entry: EventTraceEntry
): void {
  if (!get().eventTraceEnabled) return;
  const label = entry.scriptKey
    ? `${entry.id} (${entry.scriptKey}${entry.exportName ? `#${entry.exportName}` : ''})`
    : entry.id;
  const metaParts: string[] = [];
  if (entry.sceneId) metaParts.push(tr('场景 {id}', { id: entry.sceneId }));
  if (entry.eventIndex !== undefined) metaParts.push(tr('槽位 {id}', { id: entry.eventIndex }));
  const msg =
    phase === 'start'
      ? tr('[事件开始] {label}{meta}', {
          label,
          meta: metaParts.length ? ` · ${metaParts.join(' · ')}` : '',
        })
      : tr('[事件结束] {label}', { label });
  if (typeof console !== 'undefined' && typeof console.info === 'function') {
    console.info(`[JYX3 EventTrace] ${msg}`);
  }
  const logEntry: ModExtensionLogEntry = {
    level: 'info',
    message: msg,
    timestamp: Date.now(),
    scriptKey: entry.scriptKey ?? entry.id,
  };
  set((s) => ({ debugLogs: [...s.debugLogs, logEntry].slice(-200) }));
}

let debugInvincibleUnsub: (() => void) | null = null;
/** Console `quickbattle 1`: battles are won without being fought. */
let debugQuickBattle = false;
let lastNotifiedDebugConfigKey: string | null = null;

const isNumToken = (s: string | undefined) => s !== undefined && /^[+-]?\d+$/.test(s);

function findConsoleRole(state: GameStoreState, token?: string): RoleInstance | undefined {
  const rt = state.runtime;
  if (!rt) return undefined;
  if (!token) return getPartyLeader(rt.party, state.activeMod.protagonistId);
  const matchById = (r: { characterId?: string; id?: string }) => (r.characterId ?? r.id) === token;
  const byId =
    rt.party.find(matchById) ??
    Object.values(rt.allRoles).find(matchById);
  if (byId) return byId;
  const defById = state.activeMod.characters.find(matchById);
  if (defById) return createRoleInstance(defById);
  const matchByName = (r: { name?: string }) =>
    r.name === token || (r.name ? tMod(r.name) === token : false);
  const byName =
    rt.party.find(matchByName) ??
    Object.values(rt.allRoles).find(matchByName);
  if (byName) return byName;
  const defByName = state.activeMod.characters.find(matchByName);
  return defByName ? createRoleInstance(defByName) : undefined;
}

/** Applies `fn` to the role in the party and in `allRoles` (creating the stored copy if needed). */
function patchConsoleRole(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  roleId: string,
  fn: (role: RoleInstance) => RoleInstance
): RoleInstance | undefined {
  const rt = get().runtime;
  if (!rt) return undefined;
  const base = findConsoleRole(get(), roleId);
  if (!base) return undefined;
  const inParty = rt.party.some((p) => p.characterId === roleId);
  const next = limitRoleAttrs(fn({ ...base, skills: base.skills.map((s) => ({ ...s })) }), inParty, get().modExtensionRuntime);
  set({
    runtime: {
      ...rt,
      party: rt.party.map((p) => (p.characterId === roleId ? next : p)),
      allRoles: { ...rt.allRoles, [roleId]: { ...next } },
    },
  });
  return next;
}

function setDebugInvincible(on: boolean): void {
  debugInvincibleUnsub?.();
  debugInvincibleUnsub = null;
  if (!on) return;
  // Refill every living player unit right after it takes damage (JYX2 `whosyourdad`).
  debugInvincibleUnsub = useGameStore.subscribe((s) => {
    const b = s.battle;
    if (!b || b.status !== 'ongoing') return;
    const itemsById = buildItemMap(s.activeMod);
    const maxHpOf = (u: BattleUnit) =>
      Math.max(u.role.maxHp, getEffectiveStats(u.role, itemsById, s.modExtensionRuntime).maxHp);
    if (!b.units.some((u) => u.team === 'player' && u.alive && u.role.hp < maxHpOf(u))) return;
    useGameStore.setState({
      battle: {
        ...b,
        units: b.units.map((u) => {
          const cap = maxHpOf(u);
          return u.team === 'player' && u.alive && u.role.hp < cap ? { ...u, role: { ...u.role, hp: cap } } : u;
        }),
      },
    });
  });
}

/** Engine built-in console commands; returns `undefined` when the command is not one of them. */
async function runBuiltinDebugCommand(
  get: () => GameStoreState,
  set: Parameters<typeof createModExtensionHostAdapter>[1],
  raw: string
): Promise<boolean | undefined> {
  const [cmdRaw, ...args] = raw.split(/\s+/);
  const cmd = cmdRaw.toLowerCase();
  const { pushToast } = get();
  const state = get();
  const roleName = (r: RoleInstance) => (r.name ? tMod(r.name) : r.characterId);
  const needRuntime = () => {
    if (state.runtime) return false;
    pushToast(tr('请先开始游戏'), 'warn');
    return true;
  };
  const roleNotFound = (token?: string) => {
    pushToast(tr('未找到角色：{val}', { val: token ?? '' }), 'warn');
    return false;
  };

  switch (cmd) {
    case 'help':
    case '?':
    case '帮助': {
      const modCmds = state.modExtensionRuntime?.getConsoleCommands?.().map((c) => c.name) ?? [];
      pushToast(
        tr('支持指令：{list}', { list: debugConsoleHelp() }) +
          ' | ' + tr('原版剧情指令，如 AddItem(10,1)、Join(36)') +
          (modCmds.length ? ' | MOD: ' + modCmds.join(' | ') : ''),
        'info'
      );
      return false;
    }
    case 'item': {
      if (needRuntime()) return false;
      const token = args[0];
      const item = state.activeMod.items.find(
        (i) => i.id === token || i.name === token || tMod(i.name) === token
      );
      if (!token || !item) {
        pushToast(tr('未找到物品：{val}', { val: token ?? '' }), 'warn');
        return false;
      }
      const count = isNumToken(args[1]) ? Number(args[1]) : 1;
      createModExtensionHostAdapter(get, set).addItem?.(item.id, count, true);
      return false;
    }
    case 'silver':
    case 'money': {
      if (needRuntime() || !isNumToken(args[0])) return false;
      const rt = get().runtime!;
      set({ runtime: { ...rt, silver: Math.max(0, rt.silver + Number(args[0])) } });
      pushToast(tr('银两 {val}', { val: (Number(args[0]) >= 0 ? '+' : '') + args[0] }), 'success');
      return false;
    }
    case 'set_attack':
    case 'attr': {
      if (needRuntime()) return false;
      const parts = cmd === 'set_attack' ? ['attack', ...args] : args;
      const roleToken = parts.length >= 3 ? parts[0] : undefined;
      const [keyRaw, valRaw] = parts.length >= 3 ? parts.slice(1) : parts;
      const key = keyRaw ? CONSOLE_ROLE_ATTRS[keyRaw.toLowerCase()] ?? CONSOLE_ROLE_ATTRS[keyRaw] : undefined;
      if (!key || !isNumToken(valRaw)) {
        pushToast(tr('用法：attr [角色] <属性> <值>，属性如 attack / maxHp / 轻功'), 'warn');
        return false;
      }
      const role = findConsoleRole(get(), roleToken);
      if (!role) return roleNotFound(roleToken);
      const next = patchConsoleRole(get, set, role.characterId, (r) => ({ ...r, [key]: Number(valRaw) }));
      if (next) pushToast(tr('{name} 的 {key} 设为 {val}', { name: roleName(next), key, val: Number(next[key]) }), 'success');
      return false;
    }
    case 'levelup':
    case 'level':
    case 'exp': {
      if (needRuntime()) return false;
      const lastNum = isNumToken(args[args.length - 1]);
      const roleToken = lastNum ? (args.length >= 2 ? args[0] : undefined) : args[0];
      const amount = lastNum ? Number(args[args.length - 1]) : 1;
      if (cmd === 'exp' && !lastNum) {
        pushToast(tr('用法：exp [角色] <数量>'), 'warn');
        return false;
      }
      const role = findConsoleRole(get(), roleToken);
      if (!role) return roleNotFound(roleToken);
      const { activeMod: mod, modExtensionRuntime: hooks } = get();
      let cur = role;
      let curInv = get().runtime?.inventory ?? [];
      const logs: string[] = [];
      const craftLogs: string[] = [];
      const times = cmd === 'exp' ? 1 : Math.max(1, Math.min(100, amount));
      for (let i = 0; i < times; i++) {
        const gain =
          cmd === 'exp' ? Math.max(0, amount) : Math.max(0, expNeededForLevel(cur.level, cur, hooks) - cur.exp);
        const res = applyExpAndLevelUp(cur, gain, mod, curInv, hooks);
        if (cmd !== 'exp' && res.role.level === cur.level) break;
        cur = res.role;
        logs.push(...res.logs);
        if (res.craftedItems.length > 0) {
          const crafted = applyCraftedItemsToInventory(curInv, res.craftedItems, cur.name, mod);
          curInv = crafted.inventory;
          craftLogs.push(...crafted.logs);
        }
      }
      patchConsoleRole(get, set, role.characterId, () => cur);
      if (craftLogs.length > 0) {
        set((s) => (s.runtime ? { runtime: { ...s.runtime, inventory: curInv } } : s));
        for (const msg of craftLogs) pushToast(msg, 'success');
      }
      pushToast(
        tr('{name} 等级 {from} → {to}', { name: roleName(cur), from: role.level, to: cur.level }),
        cur.level > role.level ? 'success' : 'info'
      );
      return false;
    }
    case 'learn': {
      if (needRuntime()) return false;
      const skillToken = args[args.length - 1];
      const roleToken = args.length >= 2 ? args[0] : undefined;
      const skill = state.activeMod.skills.find(
        (s) => s.id === skillToken || s.name === skillToken || tMod(s.name) === skillToken
      );
      if (!skillToken || !skill) {
        pushToast(tr('未找到武功：{val}', { val: skillToken ?? '' }), 'warn');
        return false;
      }
      const role = findConsoleRole(get(), roleToken);
      if (!role) return roleNotFound(roleToken);
      const res = learnMagicOnRole(role, skill.id, { source: 'story', hooks: get().modExtensionRuntime });
      if (!res.ok) {
        pushToast(res.reason ?? tr('无法学会该武功'), 'warn');
        return false;
      }
      patchConsoleRole(get, set, role.characterId, () => res.role);
      pushToast(tr('{name} 学会了【{skill}】', { name: roleName(role), skill: tMod(skill.name) }), 'success');
      return false;
    }
    case 'heal': {
      if (needRuntime()) return false;
      const itemsById = buildItemMap(get().activeMod);
      const hooks = get().modExtensionRuntime;
      for (const member of get().runtime?.party ?? []) {
        patchConsoleRole(get, set, member.characterId, (r) => {
          const eff = getEffectiveStats(r, itemsById, hooks);
          return {
            ...r,
            hp: Math.max(1, eff.maxHp),
            mp: Math.max(0, eff.maxMp),
            hurt: 0,
            poison: 0,
            tili: getRoleMaxTili(r, hooks),
          };
        });
      }
      pushToast(tr('全队已恢复'), 'success');
      return false;
    }
    case 'win': {
      const b = get().battle;
      if (!b || b.status !== 'ongoing') {
        pushToast(tr('当前不在战斗中'), 'warn');
        return false;
      }
      clearBattleTimers();
      set({
        battle: {
          ...b,
          status: 'victory',
          units: b.units.map((u) => (u.team === 'enemy' ? { ...u, alive: false, role: { ...u.role, hp: 0 } } : u)),
        },
      });
      checkBattleResolution(get, set, 120);
      return true;
    }
    case 'whosyourdad': {
      const on = args[0] === undefined ? true : args[0] === '1';
      setDebugInvincible(on);
      pushToast(on ? tr('无敌模式：开') : tr('无敌模式：关'), 'info');
      return false;
    }
    case 'quickbattle': {
      debugQuickBattle = args[0] === undefined ? true : args[0] === '1';
      pushToast(debugQuickBattle ? tr('快速战斗（直接获胜）：开') : tr('快速战斗（直接获胜）：关'), 'info');
      return false;
    }
    case 'zuoyouhubo': {
      if (needRuntime()) return false;
      const role = findConsoleRole(get());
      if (!role) return roleNotFound();
      const on = args[0] === undefined ? true : args[0] === '1';
      patchConsoleRole(get, set, role.characterId, (r) => ({ ...r, zuoyouhubo: on }));
      pushToast(on ? tr('主角左右互搏：开') : tr('主角左右互搏：关'), 'success');
      return false;
    }
    case 'eventlog':
    case 'scriptid':
    case 'trace': {
      const rawArg = args[0]?.toLowerCase();
      const next =
        rawArg === undefined
          ? !get().eventTraceEnabled
          : rawArg === '1' || rawArg === 'on' || rawArg === 'true';
      set({ eventTraceEnabled: next });
      pushToast(next ? tr('事件脚本追踪：开') : tr('事件脚本追踪：关'), 'info');
      return false;
    }
    case 'transportwei': {
      if (needRuntime()) return false;
      const inn = moveWeiToAnotherInn(get, set);
      if (inn) pushToast(tr('韦小宝去了{name}', { name: inn }), 'success');
      else pushToast(tr('韦小宝不在当前场景，或还没和他说过话'), 'warn');
      return false;
    }
    default:
      return undefined;
  }
}

/**
 * Console form of the classic story instructions (`AddItem(10,1)`, `Join 36`). Returns whether to
 * close the console, or `undefined` when the input names no instruction.
 */
async function runStoryConsoleCommand(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  raw: string
): Promise<boolean | undefined> {
  const call = parseStoryConsoleCall(raw);
  if (!call) return undefined;
  const { pushToast } = get();
  const epoch = storySessionEpoch;
  const extRt = await ensureModExtensionRuntime(get, set as Parameters<typeof ensureModExtensionRuntime>[1], {
    onlyIfCoreScripts: true,
  });
  if (epoch !== storySessionEpoch) return true;
  const host = get()._createLuaBridgeHost({
    ensureInputBlocked: () => {
      if (get().isEventRunning && !get().isEventBlockingInput) set({ isEventBlockingInput: true });
    },
  });
  const target = resolveStoryConsoleCall(extRt ? extRt.createStory(host) : createStoryContext(host), call);
  if (!target) return undefined;
  if (target.kind === 'retired') {
    pushToast(tr('{name} 是原版的废弃指令，没有作用', { name: call.name }), 'info');
    return false;
  }
  if (!get().runtime) {
    pushToast(tr('请先开始游戏'), 'warn');
    return false;
  }
  if (get().isEventRunning) {
    pushToast(tr('剧情进行中，稍后再执行'), 'warn');
    return false;
  }
  const report = (value: unknown) => {
    if (typeof value === 'boolean' || typeof value === 'number' || (typeof value === 'string' && value)) {
      pushToast(`${call.name} → ${String(value)}`, 'info');
    } else pushToast(tr('已执行指令 {cmd}', { cmd: call.name }), 'success');
  };
  const fail = (err: unknown) =>
    pushToast(
      tr('指令 {cmd} 执行出错: {message}', { cmd: call.name, message: err instanceof Error ? err.message : String(err) }),
      'warn'
    );
  const release = () => {
    if (epoch !== storySessionEpoch) return;
    set({ isEventRunning: false, isEventBlockingInput: false, cutsceneWaitActive: false, dialogue: null });
  };
  set({ isEventRunning: true });
  try {
    const out = target.run();
    if (out instanceof Promise) {
      // Dialogue, battles and walks need the screen: close the console and let them play out.
      void out.then((v) => { if (epoch === storySessionEpoch) report(v); }, (err) => { if (epoch === storySessionEpoch) fail(err); }).finally(release);
      return true;
    }
    report(out);
  } catch (err) {
    fail(err);
  }
  release();
  return false;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  appMode: 'store',
  returnToEditorAfterTest: false,
  activeMod: createBlankMod(),
  activeModOrigin: null,
  builtinMods: [
    {
      id: 'jyx2-sample-ducheng',
      label: tr('渡城残魂传 (样例MOD)'),
      subtitle: tr('21场景 · 61角色 · 249段原版剧情'),
      url: withBasePath('/mods/sample.json'),
    },
    {
      id: 'xiastart-roguelike',
      label: tr('无限肉鸽武侠 DEMO'),
      subtitle: tr('无名山谷爬塔 · 自动战斗 Build 构筑'),
      url: withBasePath('/mods/roguelike.json'),
    },
    {
      id: 'jyx2-remake',
      label: tr('金庸群侠传3D复刻版'),
      subtitle: tr('原作：河洛工作室 · 85场景 · 320角色 · 1020原版剧情 · 14本天书主线'),
      url: withBasePath('/mods/jyx2.json'),
    },
  ],
  loadingMod: false,
  customMods: [],
  saves: [],
  tempDebugSave: null,
  tempDebugSource: null,
  modStorageRev: 0,
  runtime: null,
  playerWarp: null,
  battle: null,
  activeBattleDef: null,
  battleBanner: null,
  battleUi: { mode: 'menu' },
  battleLastSkillByUnit: {},
  battleLastSkillByRole: {},
  autoBattle: false,
  battleSpeed: loadSavedBattleSpeed(),
  battleCameraFollow: loadSavedBattleCameraFollow(),
  interactTargetNameMode: loadSavedInteractTargetNameMode(),
  battleSpeedSteps: null,
  sceneWeather: null,
  graphicsQuality: savedGraphicsQuality ?? deviceQuality(),
  automaticGraphics: !savedGraphicsQuality,
  viewportMode: loadSavedViewportMode(),
  battleResultSummary: null,
  pendingVfx: null,
  battlePopupDelayMs: 0,
  battleStanceCue: null,
  battleSnapCue: null,
  battleUnitClipCue: null,
  lastMovePath: null,
  dialogue: null,
  activeShopId: null,
  shopResolve: null,
  bagRequest: null,
  battleInspectRequest: null,
  ending: null,
  gameOver: false,
  screenRedFlash: false,
  pendingBattleSelect: null,
  pendingOwnerTransfer: null,
  pendingCastration: null,
  isEventRunning: false,
  isEventBlockingInput: false,
  eventTraceEnabled: false,
  activeEventStack: [],
  lastEventTrace: null,
  debugLogs: [],
  clearDebugLogs: () => set({ debugLogs: [] }),
  isTimelineActive: false,
  cutsceneWaitActive: false,
  cutsceneQueue: [],
  screenDark: false,
  screenVignette: false,
  toasts: [],
  audioMuted: audioEngine.isMuted(),
  routeHydrated: false,
  pendingSaveLoadLabel: null,
  saveLoadSeq: 0,
  modExtensionRuntime: null,
  pendingScriptTrust: null,
  pendingEnginePermission: null,
  allowOnlineEngineMods: readAllowOnlineEngineMods(),
  activeCustomPanel: null,

  resolveEnginePermission: (choice) => {
    const fn = pendingEnginePermissionResolver;
    pendingEnginePermissionResolver = null;
    set({ pendingEnginePermission: null });
    fn?.(choice);
  },
  setAllowOnlineEngineMods: (allow) => {
    writeAllowOnlineEngineMods(allow);
    const pending = get().pendingEnginePermission;
    set({
      allowOnlineEngineMods: allow,
      // An open request blocked only by this setting becomes grantable right away.
      pendingEnginePermission:
        pending && allow && pending.decision === 'disabled-by-setting'
          ? { ...pending, decision: 'prompt' }
          : pending,
    });
  },
  resolveScriptTrust: (trusted) => {
    const fn = pendingScriptTrustResolver;
    pendingScriptTrustResolver = null;
    set({ pendingScriptTrust: null });
    fn?.(trusted);
  },

  openCustomPanel: (panelId, params) => {
    const waiter = customPanelResults.wait(panelId);
    const initialTab =
      typeof params?.tab === 'string' && params.tab.trim() ? params.tab.trim() : undefined;
    set((s) => ({
      activeCustomPanel: {
        panelId,
        params,
        activeTabId:
          initialTab ??
          (s.activeCustomPanel?.panelId === panelId ? s.activeCustomPanel.activeTabId : undefined),
        version: (s.activeCustomPanel?.version ?? 0) + 1,
      },
    }));
    return waiter;
  },

  closeCustomPanel: (panelId, result) => {
    const open = get().activeCustomPanel;
    if (!open || (panelId && open.panelId !== panelId)) return;
    if (result !== undefined) customPanelResults.setResult(open.panelId, result);
    set({ activeCustomPanel: null });
  },

  setCustomPanelTab: (tabId) => {
    set((s) =>
      s.activeCustomPanel
        ? {
            activeCustomPanel: {
              ...s.activeCustomPanel,
              activeTabId: tabId,
              version: s.activeCustomPanel.version + 1,
            },
          }
        : s
    );
  },

  refreshCustomPanel: () => {
    set((s) =>
      s.activeCustomPanel
        ? {
            activeCustomPanel: {
              ...s.activeCustomPanel,
              version: s.activeCustomPanel.version + 1,
            },
          }
        : s
    );
  },

  initPersistence: async () => {
    try {
      const [customMods, saves] = await Promise.all([listStoredMods(), listSaveSlots()]);
      set({ customMods, saves });
      await useModStore.getState().initSources(customMods);
      await setActiveModI18nContext(get().activeMod.meta.id, get().activeMod.locales, get().activeMod.uiTerms);
    } catch {
      // keep store resilient
    } finally {
      set({ loadingMod: false });
    }
  },

  setRouteHydrated: (routeHydrated) => set({ routeHydrated }),

  restoreRuntimeSession: (mod, runtime, opts) => {
    clearBattleTimers();
    endStorySession();
    clearPreBattleBgmState();
    audioEngine.stopPreview();
    activeBattleSessionId++;
    battlePromiseResolver = null;
    battleVisualReadyResolver = null;
    pendingVisualReadyBattleKey = null;
    const cloned = cloneMod(mod);
    void setActiveModI18nContext(cloned.meta.id, cloned.locales, cloned.uiTerms);
    const scene = cloned.scenes.find((s) => s.id === runtime.sceneId) ?? cloned.scenes[0];
    applySceneEntryBgm(cloned, scene);
    const playtimeMs = Math.max(0, (opts?.playtimeSec ?? 0) * 1000);
    const repairedEvents = repairLegacyEventState(cloned, runtime.eventOverrides, runtime.eventCounters);
    const repairedShops = repairRoamingShopKeepers(
      cloned,
      runtime.sceneObjectStates,
      repairedEvents.eventOverrides,
      runtime.hiddenEntities
    );
    const repairedTriggeredOnce = pruneSlotTriggeredOnce(cloned, runtime.triggeredOnce);
    set((s) => ({
      activeMod: cloned,
      activeModOrigin: opts?.origin !== undefined ? opts.origin : s.activeModOrigin,
      appMode: 'playing',
      loadingMod: false,
      returnToEditorAfterTest: Boolean(opts?.fromEditor),
      playerWarp: null,
      battle: null,
      activeBattleDef: null,
      battleResultSummary: null,
      battleLastSkillByUnit: {},
      battleLastSkillByRole: {},
      dialogue: null,
      activeShopId: null,
      activeCustomPanel: null,
      ending: null,
      gameOver: false,
      screenRedFlash: false,
      pendingBattleSelect: null,
      pendingOwnerTransfer: null,
      pendingCastration: null,
      isEventRunning: false,
      isEventBlockingInput: false,
      isTimelineActive: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
      runtime: {
        ...claimStuckCompanionItems(migrateSaveSexes(runtime)),
        sceneId: scene?.id ?? runtime.sceneId,
        triggeredOnce: repairedTriggeredOnce,
        hiddenEntities: repairedShops.hiddenEntities,
        eventOverrides: repairedShops.eventOverrides,
        eventCounters: repairedEvents.eventCounters,
        modData: runtime.modData ?? {},
        startedAtMs: Date.now() - playtimeMs,
      },
    }));
    void ensureModExtensionRuntime(get, set, {
      force: true,
      onlyIfCoreScripts: true,
      onReady: (rt) => {
        rt.emitHookSync('game.onLoad', { runtime: get().runtime });
      },
    });
  },

  selectBuiltinMod: async (modId) => {
    const builtinOrigin: ActiveModOrigin = {
      sourceKind: 'builtin',
      sourceId: 'jyx3-builtin',
      sourceName: tr('官方内置数据源'),
      writable: false,
    };
    const cached = loadedBuiltinCache.get(modId);
    if (cached) {
      await setActiveModI18nContext(cached.meta.id, cached.locales, cached.uiTerms);
      set({ activeMod: cloneMod(cached), activeModOrigin: builtinOrigin });
      audioEngine.setMusicPrefix(resolveModMusicPrefix(cached));
      audioEngine.playBgm(cached.jyx2Meta?.titleMusicId ?? '16');
      if (get().appMode === 'title' || get().appMode === 'playing') {
        void ensureModExtensionRuntime(get, set, { force: true, onlyIfCoreScripts: true });
      }
      return;
    }
    const entry = get().builtinMods.find((m) => m.id === modId);
    if (!entry?.url || typeof fetch === 'undefined') return;
    set({ loadingMod: true });
    try {
      const resp = await fetchWithRetry(entry.url, undefined, { retries: 3, timeoutMs: 45_000 });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const pkg = (await resp.json()) as ModPackage;
      loadedBuiltinCache.set(modId, pkg);
      await setActiveModI18nContext(pkg.meta.id, pkg.locales, pkg.uiTerms);
      set({ activeMod: cloneMod(pkg), activeModOrigin: builtinOrigin, loadingMod: false });
      audioEngine.setMusicPrefix(resolveModMusicPrefix(pkg));
      audioEngine.playBgm(pkg.jyx2Meta?.titleMusicId ?? '16');
      if (get().appMode === 'title' || get().appMode === 'playing') {
        void ensureModExtensionRuntime(get, set, { force: true, onlyIfCoreScripts: true });
      }
    } catch {
      set({ loadingMod: false });
    }
  },

  setActiveMod: (mod, origin) => {
    releaseModLobby(get().activeMod, mod);
    const cloned = cloneMod(mod);
    void setActiveModI18nContext(cloned.meta.id, cloned.locales, cloned.uiTerms);
    audioEngine.setMusicPrefix(resolveModMusicPrefix(cloned));
    set(origin !== undefined ? { activeMod: cloned, activeModOrigin: origin } : { activeMod: cloned });
    if (get().appMode === 'title' || get().appMode === 'playing') {
      void ensureModExtensionRuntime(get, set, { force: true, onlyIfCoreScripts: true });
    }
  },

  setActiveModOrigin: (origin) => {
    set({ activeModOrigin: origin });
  },

  launchModFromStore: (mod, target = 'title', origin) => {
    releaseModLobby(get().activeMod, mod);
    clearBattleTimers();
    endStorySession();
    clearPreBattleBgmState();
    audioEngine.stopPreview();
    audioEngine.stopVoice();
    audioEngine.stopAmbient();
    activeBattleSessionId++;
    battlePromiseResolver = null;
    battleVisualReadyResolver = null;
    pendingVisualReadyBattleKey = null;
    const cloned = cloneMod(mod);
    void setActiveModI18nContext(cloned.meta.id, cloned.locales, cloned.uiTerms);
    audioEngine.setMusicPrefix(resolveModMusicPrefix(cloned));
    if (target === 'title') {
      audioEngine.playBgm(cloned.jyx2Meta?.titleMusicId ?? '16');
      void get().syncCreateTeamDebugSave();
    } else {
      audioEngine.stopBgm();
    }
    set((s) => ({
      activeMod: cloned,
      activeModOrigin: origin !== undefined ? origin : s.activeModOrigin,
      appMode: target,
      loadingMod: false,
      returnToEditorAfterTest: false,
      runtime: null,
      playerWarp: null,
      battle: null,
      activeBattleDef: null,
      battleResultSummary: null,
      battleLastSkillByUnit: {},
      battleLastSkillByRole: {},
      dialogue: null,
      activeShopId: null,
      activeCustomPanel: null,
      ending: null,
      gameOver: false,
      screenRedFlash: false,
      pendingBattleSelect: null,
      pendingOwnerTransfer: null,
      pendingCastration: null,
      isEventRunning: false,
      isEventBlockingInput: false,
      isTimelineActive: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
    }));
    if (target === 'title') {
      void ensureModExtensionRuntime(get, set, { force: true, onlyIfCoreScripts: true });
    } else {
      disposeModExtensionRuntime(get, set);
    }
  },

  exitToStore: () => {
    releaseModLobby(get().activeMod);
    clearBattleTimers();
    endStorySession();
    clearPreBattleBgmState();
    audioEngine.stopPreview();
    audioEngine.stopVoice();
    audioEngine.stopAmbient();
    activeBattleSessionId++;
    battlePromiseResolver = null;
    battleVisualReadyResolver = null;
    pendingVisualReadyBattleKey = null;
    audioEngine.stopBgm();
    disposeModExtensionRuntime(get, set);
    set({
      appMode: 'store',
      returnToEditorAfterTest: false,
      runtime: null,
      playerWarp: null,
      battle: null,
      activeBattleDef: null,
      battleResultSummary: null,
      battleLastSkillByUnit: {},
      battleLastSkillByRole: {},
      dialogue: null,
      activeShopId: null,
      activeCustomPanel: null,
      ending: null,
      gameOver: false,
      screenRedFlash: false,
      pendingBattleSelect: null,
      pendingOwnerTransfer: null,
      pendingCastration: null,
      isEventRunning: false,
      isEventBlockingInput: false,
      isTimelineActive: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
      pendingSaveLoadLabel: null,
    });
  },

  saveCustomMod: async (incoming) => {
    if (isProtectedModEnvelope(incoming)) {
      const unpacked = unpackProtectedModEnvelope(incoming, { forEdit: false });
      if (!unpacked.ok) throw new Error(unpacked.error);
      let envelopeToStore: ProtectedModEnvelope = incoming;
      if (incoming.bundledAssets && Object.keys(incoming.bundledAssets).length > 0) {
        const split = splitBundledAssets(incoming as unknown as ModPackage);
        if (split.files.length > 0) {
          await stageBundledModAssets(incoming.meta.id, split.files);
        }
        const { bundledAssets: _drop, ...withoutAssets } = incoming;
        envelopeToStore = withoutAssets;
      }
      await saveStoredMod(envelopeToStore);
      const customMods = await listStoredMods();
      await useModStore.getState().syncLocalWorkspace(customMods);
      const { bundledAssets: _dropMem, ...memMod } = unpacked.mod;
      set({ customMods, activeMod: cloneMod(memMod as ModPackage) });
      return;
    }
    // Shared single-file MODs may carry their custom assets inline: move them into the MOD's
    // asset storage instead of keeping megabytes of base64 in the package record.
    const { mod } = await unpackBundledModAssets(incoming);
    await saveStoredMod(mod);
    const customMods = await listStoredMods();
    await useModStore.getState().syncLocalWorkspace(customMods);
    set({ customMods, activeMod: cloneMod(mod) });
  },

  removeCustomMod: async (modId) => {
    clearStoreEntryCoverCacheForMod(modId);
    await deleteStoredMod(modId);
    const customMods = await listStoredMods();
    await useModStore.getState().syncLocalWorkspace(customMods);
    set({ customMods });
  },

  setPendingSaveLoad: (label) => {
    set({ pendingSaveLoadLabel: label });
  },

  setAppMode: (mode) => {
    set({ appMode: mode });
  },

  toggleAudio: () => {
    const muted = audioEngine.toggleMute();
    set({ audioMuted: muted });
  },

  setGraphicsQuality: (quality) => {
    try {
      if (typeof localStorage !== 'undefined') {
        if (quality === 'auto') localStorage.removeItem('jyx3_graphics_quality');
        else localStorage.setItem('jyx3_graphics_quality', quality);
      }
    } catch {
      // Ignore storage restriction
    }
    set({
      graphicsQuality: quality === 'auto' ? deviceQuality() : quality,
      automaticGraphics: quality === 'auto',
    });
  },

  setViewportMode: (viewportMode) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('jyx3_viewport_mode', viewportMode);
    } catch {
      // Ignore storage restriction
    }
    set({ viewportMode });
  },

  setBattleCameraFollow: (enabled) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('jyx3_battle_camera_follow', enabled ? '1' : '0');
      }
    } catch {
      // Ignore storage restriction
    }
    set({ battleCameraFollow: enabled });
  },

  setInteractTargetNameMode: (mode) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('jyx3_interact_target_name_mode', mode);
      }
    } catch {
      // Ignore storage restriction
    }
    set({ interactTargetNameMode: mode });
  },

  ackCutsceneCommands: (upToId) => {
    set((s) => ({
      cutsceneQueue: s.cutsceneQueue.filter((c) => c.id > upToId),
    }));
  },

  resolveCutsceneCommand: (cmdId) => {
    const fn = cutsceneCmdResolvers.get(cmdId);
    if (fn) {
      cutsceneCmdResolvers.delete(cmdId);
      fn();
    }
  },

  skipCutsceneWait: () => {
    const fn = cutsceneWaitResolver;
    cutsceneWaitResolver = null;
    set({ cutsceneWaitActive: false });
    fn?.();
  },

  setWorldBoatState: (boat) => {
    set((s) =>
      s.runtime ? { runtime: { ...s.runtime, worldBoat: boat } } : s
    );
  },

  resolveBattlePartySelect: (selectedIds) => {
    const pending = get().pendingBattleSelect;
    set({ pendingBattleSelect: null });
    pending?.resolve(selectedIds);
  },

  confirmOwnerTransfer: () => {
    const p = get().pendingOwnerTransfer;
    set({ pendingOwnerTransfer: null });
    if (p) get().useOrEquipInventoryItem(p.itemId, p.roleIndex, { ownerTransfer: true });
  },

  cancelOwnerTransfer: () => set({ pendingOwnerTransfer: null }),

  confirmCastrateAndUse: () => {
    const p = get().pendingCastration;
    set({ pendingCastration: null });
    if (!p) return;
    // The ownership prompt, if any, was accepted before this one was shown.
    get().useOrEquipInventoryItem(p.itemId, p.roleIndex, { ownerTransfer: true, castration: true });
  },

  cancelCastration: () => set({ pendingCastration: null }),

  checkCanOpenConsole: (source) => {
    const { modExtensionRuntime: hooks, battle, isEventRunning } = get();
    if (!hooks?.hasHook('console.canOpen')) return { allow: true };
    const ctx = { source, inBattle: Boolean(battle && battle.status === 'ongoing'), isEventRunning };
    const out = hooks.invokeHookSync('console.canOpen', ctx, () => true);
    if (typeof out === 'boolean') return { allow: out };
    return normalizeGate(out, { allow: true });
  },

  runDebugCommand: async (rawCmd) => {
    const raw = rawCmd.trim();
    if (!raw) return false;
    const { pushToast, activeMod, teleportToScene, runEventById } = get();
    const extRt = await ensureModExtensionRuntime(get, set, { onlyIfCoreScripts: true });
    if (extRt) {
      const extRes = await extRt.runConsoleCommand(raw);
      if (extRes.handled) {
        if (extRes.message) pushToast(extRes.message, 'info');
        return Boolean(extRes.closeConsole);
      }
    }
    const builtin = await runBuiltinDebugCommand(get, set, raw);
    if (builtin !== undefined) return builtin;
    if (raw === 'openall') {
      set((s) =>
        s.runtime
          ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, openall: true } } }
          : s
      );
      pushToast(tr('大地图已解锁全部地点'), 'success');
      return false;
    }
    const tpMatch = /^(?:tp|scene|map)\s+(\S+)$/i.exec(raw);
    if (tpMatch) {
      const target = activeMod.scenes.find(
        (s) => s.id === tpMatch[1] || s.unitySceneName === tpMatch[1] || s.name === tpMatch[1]
      );
      if (target) {
        teleportToScene(target.id, true, { source: 'debug' });
        return true;
      }
      pushToast(tr('未找到场景：{val}', { val: tpMatch[1] }), 'warn');
      return false;
    }
    const evMatch = /^event\s+(\S+)$/i.exec(raw);
    if (evMatch) {
      void runEventById(evMatch[1]);
      return true;
    }
    if (raw === 'debugsave' || raw === 'debugsave load' || raw === 'createteam' || raw === 'createteam load') {
      const shouldLoad = /\s+load$/i.test(raw);
      const saved = await get().syncCreateTeamDebugSave({ forceToast: true });
      if (!saved) {
        pushToast(tr('未在调试配置中解析到有效条目'), 'warn');
        return false;
      }
      if (shouldLoad) {
        get().loadFromSave(saved);
        return true;
      }
      return false;
    }
    const btlMatch = /^battle\s+(.+)$/i.exec(raw);
    if (btlMatch) {
      const token = btlMatch[1].trim();
      if (!get().runtime) {
        pushToast(tr('请先开始游戏'), 'warn');
        return false;
      }
      if (get().battle) {
        pushToast(tr('当前已在战斗中'), 'warn');
        return false;
      }
      if (get().isEventRunning) {
        pushToast(tr('剧情进行中，暂时无法直接进入战斗'), 'warn');
        return false;
      }
      const targetBattle = get().activeMod.battles.find(
        (b) => b.id === token || b.name === token || tMod(b.name) === token
      );
      if (targetBattle) {
        void initBattleSession(targetBattle, get, set).then(() => {
          const curScene = get().getCurrentScene();
          audioEngine.playBgm(resolveFallbackBgm(get().activeMod, curScene));
        });
        return true;
      }
      pushToast(tr('未找到战斗：{val}', { val: token }), 'warn');
      return false;
    }
    const story = await runStoryConsoleCommand(get, set, raw);
    if (story !== undefined) return story;
    pushToast(tr('未知指令：{val}，输入 help 查看全部指令', { val: raw.split(/\s+/)[0] }), 'warn');
    return false;
  },

  pushToast: (text, tone = 'info') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, text, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3200);
  },

  startNewGame: (protagonistRole, fromEditor = false, startSceneOverride, opts) => {
    const newGameParams = opts?.params && typeof opts.params === 'object' ? { ...opts.params } : {};
    const prevRuntime = get().runtime;
    clearBattleTimers();
    endStorySession();
    clearPreBattleBgmState();
    audioEngine.stopPreview();
    activeBattleSessionId++;
    battlePromiseResolver = null;
    battleVisualReadyResolver = null;
    pendingVisualReadyBattleKey = null;
    const mod = get().activeMod;
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId) ?? mod.characters[0];
    const mainRole = protagonistRole ? { ...protagonistRole } : createRoleInstance(protDef);
    const party: RoleInstance[] = [mainRole];
    const allRoles: Record<string, RoleInstance> = { [mainRole.characterId]: { ...mainRole } };

    for (const pid of mod.startingPartyIds) {
      if (pid === protDef.id) continue;
      const def = mod.characters.find((c) => c.id === pid);
      if (def) {
        const inst = createRoleInstance(def);
        party.push(inst);
        allRoles[inst.characterId] = { ...inst };
      }
    }

    const startSceneId = startSceneOverride || mod.startSceneId;
    const scene = mod.scenes.find((s) => s.id === startSceneId) ?? mod.scenes[0];
    const spawn = scene?.spawnPoint ?? { x: 0, y: 0, z: 8, rotY: 0 };

    applySceneEntryBgm(mod, scene);

    set({
      appMode: 'playing',
      returnToEditorAfterTest: fromEditor,
      playerWarp: null,
      battle: null,
      activeBattleDef: null,
      battleResultSummary: null,
      battleLastSkillByUnit: {},
      battleLastSkillByRole: {},
      dialogue: null,
      activeShopId: null,
      activeCustomPanel: null,
      ending: null,
      gameOver: false,
      screenRedFlash: false,
      pendingBattleSelect: null,
      pendingOwnerTransfer: null,
      pendingCastration: null,
      isEventRunning: false,
      isEventBlockingInput: false,
      isTimelineActive: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
      runtime: {
        sceneId: scene.id,
        playerPos: { ...spawn },
        silver: mod.startingSilver,
        party,
        allRoles,
        inventory: mod.startingItems.map((i) => ({ ...i })),
        flags: {},
        openedChests: [],
        openedChestIds: [],
        triggeredOnce: [],
        hiddenEntities: [],
        eventOverrides: {},
        eventCounters: {},
        eventPics: {},
        fixObjectFlags: {},
        sceneObjectStates: {},
        shopBoughtCounts: {},
        itemOwners: {},
        leaveMusicOverride: {},
        startDateIso: new Date().toISOString(),
        questLog: [tr('踏入【{name}】江湖', { name: tMod(mod.meta.name) })],
        startedAtMs: Date.now(),
        modData: {},
      },
    });

    void ensureModExtensionRuntime(get, set, {
      force: Boolean(prevRuntime) || fromEditor,
      onlyIfCoreScripts: true,
      onReady: (rt) => {
        rt.emitHookSync('game.onNewGame', {
          params: newGameParams,
          runtime: get().runtime,
          protagonist: getPartyLeader(get().runtime?.party, get().activeMod.protagonistId) ?? null,
        });
      },
    });

    // Only auto-run enter triggers immediately on non-GLB scenes (GLB scenes trigger after 3D compose completes)
    const enterTrig = scene?.triggers[0];
    if (enterTrig && enterTrig.autoTrigger && !scene?.sceneGltfUrl) {
      const epoch = storySessionEpoch;
      setTimeout(() => {
        if (epoch === storySessionEpoch) void get().triggerSceneEventById(enterTrig.id);
      }, 450);
    }
  },

  exitToTitle: () => {
    clearBattleTimers();
    endStorySession();
    clearPreBattleBgmState();
    audioEngine.stopPreview();
    activeBattleSessionId++;
    battlePromiseResolver = null;
    battleVisualReadyResolver = null;
    pendingVisualReadyBattleKey = null;
    audioEngine.stopVoice();
    audioEngine.stopAmbient();
    const mod = get().activeMod;
    audioEngine.setMusicPrefix(resolveModMusicPrefix(mod));
    audioEngine.playBgm(mod.jyx2Meta?.titleMusicId ?? '16');
    void get().syncCreateTeamDebugSave();
    set({
      appMode: 'title',
      runtime: null,
      playerWarp: null,
      sceneWeather: null,
      battle: null,
      activeBattleDef: null,
      battleResultSummary: null,
      battleLastSkillByUnit: {},
      battleLastSkillByRole: {},
      dialogue: null,
      activeShopId: null,
      activeCustomPanel: null,
      ending: null,
      gameOver: false,
      screenRedFlash: false,
      pendingBattleSelect: null,
      pendingOwnerTransfer: null,
      pendingCastration: null,
      isEventRunning: false,
      isEventBlockingInput: false,
      isTimelineActive: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
    });
    void ensureModExtensionRuntime(get, set, { force: true, onlyIfCoreScripts: true });
  },

  returnToEditor: () => {
    clearBattleTimers();
    endStorySession();
    clearPreBattleBgmState();
    audioEngine.stopPreview();
    activeBattleSessionId++;
    battlePromiseResolver = null;
    audioEngine.stopVoice();
    audioEngine.stopAmbient();
    battleVisualReadyResolver = null;
    pendingVisualReadyBattleKey = null;
    audioEngine.stopBgm();
    disposeModExtensionRuntime(get, set);
    set({
      appMode: 'editor',
      returnToEditorAfterTest: false,
      runtime: null,
      playerWarp: null,
      sceneWeather: null,
      battle: null,
      activeBattleDef: null,
      battleResultSummary: null,
      battleLastSkillByUnit: {},
      battleLastSkillByRole: {},
      dialogue: null,
      activeShopId: null,
      activeCustomPanel: null,
      ending: null,
      gameOver: false,
      screenRedFlash: false,
      pendingBattleSelect: null,
      pendingOwnerTransfer: null,
      pendingCastration: null,
      isEventRunning: false,
      isEventBlockingInput: false,
      isTimelineActive: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
    });
  },

  getCurrentScene: () => {
    const { activeMod, runtime } = get();
    if (!runtime) return undefined;
    return activeMod.scenes.find((s) => s.id === runtime.sceneId);
  },

  updatePlayerPos: (pos) => {
    set((s) => (s.runtime ? { runtime: { ...s.runtime, playerPos: pos } } : s));
  },

  teleportToScene: (sceneId, force = false, opts) => {
    const { activeMod, runtime, pushToast, modExtensionRuntime: hooks } = get();
    if (!runtime) return;
    const prevScene = activeMod.scenes.find((s) => s.id === runtime.sceneId);
    const prevSceneId = runtime.sceneId;
    const source: TeleportSource = opts?.source ?? (force ? 'debug' : 'portal');
    const rawTargetScene = activeMod.scenes.find((s) => s.id === sceneId);
    let resolvedTargetId = sceneId;
    if (hooks?.hasHook('game.onBeforeTeleport')) {
      const res = hooks.invokeHookSync(
        'game.onBeforeTeleport',
        {
          fromSceneId: prevSceneId,
          toSceneId: sceneId,
          source,
          fromIsWorldMap: Boolean(prevScene?.isWorldMap),
          toIsWorldMap: Boolean(rawTargetScene?.isWorldMap),
          force,
          isDebug: source === 'debug',
        },
        () => ({ allow: true, targetSceneId: sceneId })
      ) as { allow?: boolean; reason?: string; targetSceneId?: string } | null;
      if (res && res.allow === false) {
        if (res.reason) pushToast(res.reason, 'warn');
        return;
      }
      if (res?.targetSceneId) {
        resolvedTargetId = String(res.targetSceneId);
      }
    }
    const nextScene = activeMod.scenes.find((s) => s.id === resolvedTargetId);
    if (!nextScene) return;
    const worldScene = activeMod.scenes.find((s) => s.isWorldMap);

    if (!force && prevScene?.isWorldMap && !nextScene.isWorldMap) {
      const worldPortal = prevScene.portals.find((p) => p.targetSceneId === nextScene.id);
      if (!checkPortalCanEnter(nextScene, worldPortal?.enterCondition, runtime, pushToast)) {
        return;
      }
    }

    let nextLastWorldPos = runtime.lastWorldPos;
    if (prevScene?.isWorldMap && !nextScene.isWorldMap) {
      nextLastWorldPos = { ...runtime.playerPos };
    }

    const exitPortal =
      prevScene && prevSceneId !== nextScene.id
        ? prevScene.portals.find((p) => p.targetSceneId === nextScene.id)
        : undefined;

    let spawn =
      prevSceneId !== nextScene.id && nextScene.id === activeMod.startSceneId
        ? resolveSubSceneEntranceSpawn(nextScene, true, worldScene)
        : { ...nextScene.spawnPoint };

    if (nextScene.isWorldMap && prevSceneId !== nextScene.id) {
      const originPortal = nextScene.portals.find((p) => p.targetSceneId === prevSceneId);
      const nearSavedWorld = isSavedWorldPosAtPortal(nextScene, prevSceneId, nextLastWorldPos);
      if (nearSavedWorld && nextLastWorldPos) {
        spawn = { ...nextLastWorldPos };
      } else if (prevScene) {
        if (exitPortal?.targetSpawn) {
          spawn = { ...exitPortal.targetSpawn };
        } else if (originPortal && prevSceneId !== '70') {
          spawn = {
            x: originPortal.position.x - 1.2,
            y: originPortal.position.y,
            z: originPortal.position.z - 1.5,
            rotY: 0.785,
          };
        }
      }
    }
    // Explicit arrival point from `sdk.state.teleport(id, { spawn | pos })`.
    const named = opts?.spawn ? resolveNamedSpawn(activeMod, nextScene, opts.spawn) : null;
    if (named) spawn = named;
    if (opts?.pos && Number.isFinite(Number(opts.pos.x)) && Number.isFinite(Number(opts.pos.z))) {
      spawn = {
        x: Number(opts.pos.x),
        y: Number.isFinite(Number(opts.pos.y)) ? Number(opts.pos.y) : nextScene.spawnPoint.y,
        z: Number(opts.pos.z),
        rotY: Number.isFinite(Number(opts.pos.rotY)) ? Number(opts.pos.rotY) : (spawn.rotY ?? 0),
      };
    }
    const latestRt = get().runtime ?? runtime;
    let nextSceneObjStates = latestRt.sceneObjectStates;
    let nextEventOverrides = latestRt.eventOverrides;
    let nextHiddenEntities = latestRt.hiddenEntities;
    if (exitPortal?.extraCommand?.trim().toLowerCase() === 'transportwei') {
      const weiPatch = computeTransportWeiPatch(activeMod, latestRt);
      if (weiPatch) {
        nextSceneObjStates = weiPatch.sceneObjectStates;
        nextEventOverrides = weiPatch.eventOverrides;
        nextHiddenEntities = weiPatch.hiddenEntities;
      }
    }
    applyTransitionBgm(prevScene, nextScene, latestRt);
    set({
      runtime: {
        // Re-read: `game.onBeforeTeleport` handlers may have changed flags / modData meanwhile.
        ...latestRt,
        sceneId: nextScene.id,
        playerPos: spawn,
        lastWorldPos: nextLastWorldPos,
        sceneObjectStates: nextSceneObjStates,
        eventOverrides: nextEventOverrides,
        hiddenEntities: nextHiddenEntities,
      },
      ...(prevSceneId === nextScene.id
        ? { playerWarp: { seq: (get().playerWarp?.seq ?? 0) + 1, sceneId: nextScene.id, pos: { ...spawn, rotY: spawn.rotY ?? 0 } } }
        : { playerWarp: null }),
    });
    hooks?.emitHookSync('game.onAfterTeleport', {
      fromSceneId: prevSceneId,
      toSceneId: nextScene.id,
      fromWorldMap: Boolean(prevScene?.isWorldMap),
      toWorldMap: Boolean(nextScene.isWorldMap),
    });
    pushToast(tr('到达【{name}】', { name: tMod(nextScene.name) }), 'info');
  },

  interactWithTarget: async (target, useItemId) => {
    const state = get();
    if (!state.runtime || state.isEventRunning || state.battle) return;
    const scene = state.getCurrentScene();
    if (!scene) return;

    if (target.kind === 'npc') {
      const npc = scene.npcs.find((n) => n.id === target.id);
      if (!npc) return;
      const ov =
        npc.eventIndex !== undefined
          ? state.runtime.eventOverrides[getOverrideKey(scene.id, npc.eventIndex)]
          : undefined;
      // The classic JYX2 data describes Wei Xiaobao's roaming copies as hidden
      // scene objects without an event id. Once one is revealed by the inn
      // transport command it must still open his merchant dialogue. Keep this
      // fallback here so every inn behaves consistently, including saves made
      // before the object override was written.
      const isWeiXiaobaoObject =
        npc.entityKind === 'object' &&
        npc.targetNodePaths?.some((path) => /(?:^|\/)Dynamic\/(?:韦小宝|weixiaobao)$/i.test(path));
      const isConfiguredShopKeeper =
        npc.eventIndex !== undefined &&
        state.activeMod.shops.some(
          (shop) => shop.id === scene.id && String(shop.triggerEventId) === String(npc.eventIndex)
        );
      const defaultEventId =
        !useItemId && (isWeiXiaobaoObject || isConfiguredShopKeeper) && !npc.eventId
          ? 'lua:938'
          : npc.eventId;
      const evId = useItemId
        ? ov?.useItemEventId ?? npc.useItemEventId
        : ov?.interactiveEventId ?? defaultEventId;

      if (evId && evId !== '-1' && evId !== 'lua:-1') {
        await get().runEventById(evId, {
          eventIndex: npc.eventIndex,
          entityKey: npc.id,
          useItemId,
        });
      } else if (!useItemId) {
        const ch = state.activeMod.characters.find((c) => c.id === npc.characterId);
        await new Promise<void>((resolve) => {
          set({
            dialogue: {
              kind: 'talk',
              speakerId: npc.characterId,
              speakerName: npc.displayName ?? ch?.name ?? tr('江湖人士'),
              portraitId: ch?.portraitId ?? '0',
              text: ch?.bio || tr('幸会，少侠！'),
              side: 'left',
              resolve,
            },
          });
        });
        set({ dialogue: null });
      }
      return;
    }

    if (target.kind === 'trigger') {
      const trig = scene.triggers.find((trDef) => trDef.id === target.id);
      if (!trig || trig.eventIndex === undefined) return;
      const ov = state.runtime.eventOverrides[getOverrideKey(scene.id, trig.eventIndex)];
      const evId = useItemId ? ov?.useItemEventId : ov?.interactiveEventId;
      if (evId && evId !== '-1' && evId !== 'lua:-1' && evId !== '-2' && evId !== 'lua:-2') {
        await get().runEventById(evId, {
          eventIndex: trig.eventIndex,
          entityKey: trig.id,
          useItemId,
        });
      }
      return;
    }

    if (target.kind === 'chest') {
      const chest = scene.chests.find((c) => c.id === target.id);
      if (!chest) return;
      const ov =
        chest.eventIndex !== undefined
          ? state.runtime.eventOverrides[getOverrideKey(scene.id, chest.eventIndex)]
          : undefined;
      const effInter = ov?.interactiveEventId ?? chest.eventId;
      const effUseItem = ov?.useItemEventId ?? chest.useItemEventId;
      const effEvId = useItemId ? effUseItem : effInter;

      if (effEvId && effEvId !== '-1' && effEvId !== 'lua:-1' && effEvId !== '-2' && effEvId !== 'lua:-2') {
        await get().runEventById(effEvId, {
          eventIndex: chest.eventIndex,
          entityKey: chest.id,
          useItemId,
        });
        return;
      }

      if (
        state.runtime.openedChests.includes(chest.id) ||
        (chest.chestId && state.runtime.openedChestIds.includes(chest.chestId))
      ) {
        state.pushToast(tr('此箱已空。'), 'info');
        return;
      }
      if (chest.requiredFlag && !state.runtime.flags[chest.requiredFlag]) {
        state.pushToast(tr('宝箱封印未解，尚无法开启！'), 'warn');
        return;
      }
      const isChestLockedNow = effUseItem
        ? effUseItem !== '-1' && effUseItem !== 'lua:-1'
        : Boolean(chest.isLocked);
      if (isChestLockedNow || effInter === '-1' || effInter === 'lua:-1') {
        if (!chest.items.length && chest.silver === 0) {
          state.pushToast(tr('此箱已上锁，或许需要特定钥匙开启。'), 'warn');
          return;
        }
      }

      audioEngine.playSfx('chest');
      let inv = [...state.runtime.inventory];
      const rewardLines: string[] = [];
      for (const entry of chest.items) {
        inv = addInventoryItem(inv, entry.itemId, entry.count);
        const item = state.activeMod.items.find((i) => i.id === entry.itemId);
        rewardLines.push(`【${item?.name ? tMod(item.name) : entry.itemId}】 × ${entry.count}`);
      }
      if (chest.silver > 0) rewardLines.push(tr('银两 {silver} 两', { silver: chest.silver }));

      set((s) =>
        s.runtime
          ? {
              cutsceneQueue: [
                ...s.cutsceneQueue,
                {
                  id: nextCutsceneCmdId++,
                  type: 'open_chest',
                  entityKey: chest.id,
                  chestId: chest.chestId,
                  displayType: chest.displayType ?? 'setOpened',
                  prefabKey: chest.prefabKey,
                  targetPath: chest.targetNodePaths?.[0],
                },
              ],
              runtime: {
                ...s.runtime,
                silver: s.runtime.silver + chest.silver,
                inventory: inv,
                openedChests: [...s.runtime.openedChests, chest.id],
                openedChestIds: chest.chestId
                  ? Array.from(new Set([...s.runtime.openedChestIds, chest.chestId]))
                  : s.runtime.openedChestIds,
              },
            }
          : s
      );

      state.pushToast(
        tr('开启【{name}】，获得：{val}', { name: tMod(chest.name), val: rewardLines.join('、') || tr('空空如也') }),
        'success'
      );
      return;
    }

    if (target.kind === 'portal') {
      const portal = scene.portals.find((p) => p.id === target.id);
      if (!portal) return;
      if (portal.requiredFlag && !state.runtime.flags[portal.requiredFlag]) {
        state.pushToast(tr('前方道路尚未打通。'), 'warn');
        return;
      }
      const hooks = state.modExtensionRuntime;
      const rawPortalTarget = state.activeMod.scenes.find((s) => s.id === portal.targetSceneId);
      let targetSceneId = portal.targetSceneId;
      if (hooks?.hasHook('game.onBeforeTeleport')) {
        const tpRes = hooks.invokeHookSync(
          'game.onBeforeTeleport',
          {
            fromSceneId: scene.id,
            toSceneId: portal.targetSceneId,
            source: 'portal',
            fromIsWorldMap: Boolean(scene.isWorldMap),
            toIsWorldMap: Boolean(rawPortalTarget?.isWorldMap),
            isDebug: false,
          },
          () => ({ allow: true, targetSceneId: portal.targetSceneId })
        ) as { allow?: boolean; reason?: string; targetSceneId?: string } | null;
        if (tpRes && tpRes.allow === false) {
          if (tpRes.reason) state.pushToast(tpRes.reason, 'warn');
          return;
        }
        if (tpRes?.targetSceneId) targetSceneId = String(tpRes.targetSceneId);
      }
      const nextScene = state.activeMod.scenes.find((s) => s.id === targetSceneId);
      if (!nextScene) return;
      if (!checkPortalCanEnter(nextScene, portal.enterCondition, state.runtime, state.pushToast)) {
        return;
      }
      let nextLastWorldPos = state.runtime.lastWorldPos;
      if (scene.isWorldMap && !nextScene.isWorldMap) {
        nextLastWorldPos = { ...state.runtime.playerPos };
      }

      const worldScene = state.activeMod.scenes.find((s) => s.isWorldMap);
      let spawn =
        portal.targetSpawn ??
        (!nextScene.isWorldMap && nextScene.id === state.activeMod.startSceneId
          ? resolveSubSceneEntranceSpawn(nextScene, true, worldScene)
          : nextScene.spawnPoint);

      if (nextScene.isWorldMap && scene.id !== nextScene.id) {
        const originPortal = nextScene.portals.find((p) => p.targetSceneId === scene.id);
        const nearSavedWorld = isSavedWorldPosAtPortal(nextScene, scene.id, nextLastWorldPos);
        if (nearSavedWorld && nextLastWorldPos) {
          spawn = { ...nextLastWorldPos };
        } else if (!portal.targetSpawn && scene.id !== '70' && originPortal) {
          spawn = {
            x: originPortal.position.x - 1.2,
            y: originPortal.position.y,
            z: originPortal.position.z - 1.5,
            rotY: 0.785,
          };
        }
      }
      let nextSceneObjStates = state.runtime.sceneObjectStates;
      let nextEventOverrides = state.runtime.eventOverrides;
      let nextHiddenEntities = state.runtime.hiddenEntities;
      if (portal.extraCommand?.trim().toLowerCase() === 'transportwei') {
        const weiPatch = computeTransportWeiPatch(state.activeMod, state.runtime);
        if (weiPatch) {
          nextSceneObjStates = weiPatch.sceneObjectStates;
          nextEventOverrides = weiPatch.eventOverrides;
          nextHiddenEntities = weiPatch.hiddenEntities;
        }
      }
      audioEngine.playSfx('click');
      applyTransitionBgm(scene, nextScene, state.runtime);
      set((s) =>
        s.runtime
          ? {
              runtime: {
                ...s.runtime,
                sceneId: nextScene.id,
                playerPos: { ...spawn },
                lastWorldPos: nextLastWorldPos,
                sceneObjectStates: nextSceneObjStates,
                eventOverrides: nextEventOverrides,
                hiddenEntities: nextHiddenEntities,
              },
            }
          : s
      );
      hooks?.emitHookSync('game.onAfterTeleport', {
        fromSceneId: scene.id,
        toSceneId: nextScene.id,
        fromWorldMap: Boolean(scene.isWorldMap),
        toWorldMap: Boolean(nextScene.isWorldMap),
      });
      state.pushToast(tr('进入【{name}】', { name: tMod(nextScene.name) }), 'info');
    }
  },

  triggerSceneEventById: async (triggerId) => {
    const state = get();
    if (!state.runtime || state.isEventRunning || state.battle) return;
    const scene = state.getCurrentScene();

    if (triggerId.startsWith('npc_enter:')) {
      const npcId = triggerId.slice('npc_enter:'.length);
      const npc = scene?.npcs.find((n) => n.id === npcId);
      if (!npc || !scene) return;
      const ov =
        npc.eventIndex !== undefined
          ? state.runtime.eventOverrides[getOverrideKey(scene.id, npc.eventIndex)]
          : undefined;
      const effectiveEventId = ov?.enterEventId ?? npc.enterEventId;
      if (
        !effectiveEventId ||
        effectiveEventId === '-1' ||
        effectiveEventId === 'lua:-1' ||
        effectiveEventId === '-2' ||
        effectiveEventId === 'lua:-2'
      ) {
        return;
      }
      await get().runEventById(effectiveEventId, {
        eventIndex: npc.eventIndex,
        entityKey: npc.id,
        deferInputBlock: true,
      });
      return;
    }

    if (triggerId.startsWith('lua:') || triggerId.startsWith('ts:') || triggerId.includes('#')) {
      await get().runEventById(triggerId, { deferInputBlock: true });
      return;
    }

    const trig = scene?.triggers.find((t) => t.id === triggerId);
    if (!trig) return;
    const isSlotTrigger = trig.eventIndex !== undefined;
    if (!isSlotTrigger && trig.once && state.runtime.triggeredOnce.includes(trig.id)) return;
    const ov =
      trig.eventIndex !== undefined && scene
        ? state.runtime.eventOverrides[getOverrideKey(scene.id, trig.eventIndex)]
        : undefined;
    const effectiveEventId = ov?.enterEventId ?? trig.eventId;
    if (!effectiveEventId || effectiveEventId === '-1' || effectiveEventId === 'lua:-1') return;
    if (!isSlotTrigger && trig.once) {
      set((s) =>
        s.runtime
          ? {
              runtime: {
                ...s.runtime,
                triggeredOnce: [...s.runtime.triggeredOnce, trig.id],
              },
            }
          : s
      );
    }
    await get().runEventById(effectiveEventId, {
      eventIndex: trig.eventIndex,
      deferInputBlock: true,
    });
  },

  _createLuaBridgeHost: (ctx = {}) => {
    const epoch = storySessionEpoch;
    const set = createSessionSet(epoch);
    const state = get();
    const ensureInputBlocked =
      ctx.ensureInputBlocked ??
      (() => {
        if (get().isEventRunning && !get().isEventBlockingInput) {
          set({ isEventBlockingInput: true });
        }
      });
    const sceneIdNow = state.runtime?.sceneId ?? state.activeMod.startSceneId;
    const moneyItemId = state.activeMod.jyx2Meta?.moneyItemId ?? '174';

      const findPartyOrDef = (roleId: number) => {
        const sid = String(roleId);
        const rt = get().runtime;
        const member = rt?.party.find((p) => p.characterId === sid);
        if (member) return member;
        if (rt?.allRoles?.[sid]) return rt.allRoles[sid];
        return get().activeMod.characters.find((c) => c.id === sid);
      };

      /** Party member, else stored role, else a fresh instance of the character def. */
      const currentRoleOf = (roleId: number): RoleInstance | undefined => {
        const sid = String(roleId);
        const rt = get().runtime;
        const found = rt?.party.find((p) => p.characterId === sid) ?? rt?.allRoles?.[sid];
        if (found) return found;
        const def = get().activeMod.characters.find((c) => c.id === sid);
        return def ? createRoleInstance(def) : undefined;
      };

      // Story attribute/skill changes only announce members who are in the party (JYX2 behaviour).
      const isInParty = (roleId: number) => !!get().runtime?.party.some((p) => p.characterId === String(roleId));

      const clampAttr = (key: RoleAttrCapKey, value: number) => {
        const { attrCaps, attrMins } = getModRules();
        return Math.max(attrMins[key], Math.min(attrCaps[key], value));
      };
      const mutatePartyRole = (roleId: number, fn: (role: RoleInstance) => void) => {
        const sid = String(roleId);
        set((s) => {
          if (!s.runtime) return s;
          let inParty = false;
          const party = s.runtime.party.map((r) => {
            if (r.characterId !== sid) return r;
            inParty = true;
            const copy = { ...r, skills: r.skills.map((sk) => ({ ...sk })) };
            fn(copy);
            return limitRoleAttrs(copy, true, s.modExtensionRuntime);
          });
          const nextAll = { ...s.runtime.allRoles };
          if (inParty) {
            const p = party.find((r) => r.characterId === sid);
            if (p) nextAll[sid] = { ...p };
          } else {
            const def = s.activeMod.characters.find((c) => c.id === sid);
            const base = nextAll[sid] ?? (def ? createRoleInstance(def) : undefined);
            if (base) {
              const copy = { ...base, skills: base.skills.map((sk) => ({ ...sk })) };
              fn(copy);
              nextAll[sid] = limitRoleAttrs(copy, false, s.modExtensionRuntime);
            }
          }
          return { runtime: { ...s.runtime, party, allRoles: nextAll } };
        });
      };

      let lastSpeakerMeta: { speakerId: string; speakerName: string; portraitId: string } | null = null;
      const runSubScript = async (subRef: string) => {
        const extRt = await ensureModExtensionRuntime(get, set);
        if (!extRt || extRt.isDisposed()) return;
        const traceEntry: EventTraceEntry = {
          id: subRef,
          scriptKey: subRef.split('#')[0],
          exportName: subRef.includes('#') ? subRef.split('#')[1] : undefined,
          sceneId: get().runtime?.sceneId,
          kind: 'subscript',
        };
        set((s) => ({
          activeEventStack: [...s.activeEventStack, traceEntry],
          lastEventTrace: traceEntry,
        }));
        appendEventTraceLog(set, get, 'start', traceEntry);
        try {
          await extRt.runEventScript(subRef, luaHost);
        } finally {
          appendEventTraceLog(set, get, 'end', traceEntry);
          set((s) => ({
            activeEventStack: s.activeEventStack.filter((e) => e !== traceEntry),
          }));
        }
      };
      const enqueueAsyncCmd = (cmdData: Omit<CutsceneCommand, 'id'>, fallbackMs = 1200) => {
        const id = nextCutsceneCmdId++;
        return new Promise<void>((resolve) => {
          if (typeof window === 'undefined') {
            set((s) => ({
              cutsceneQueue: [...s.cutsceneQueue, { id, ...cmdData } as CutsceneCommand],
            }));
            resolve();
            return;
          }
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            cutsceneCmdResolvers.delete(id);
            window.clearTimeout(timer);
            resolve();
          };
          cutsceneCmdResolvers.set(id, finish);
          const timer = window.setTimeout(finish, fallbackMs);
          set((s) => ({
            cutsceneQueue: [...s.cutsceneQueue, { id, ...cmdData } as CutsceneCommand],
          }));
        });
      };

      const luaHost: StoryBridgeHost = bindToStorySession<StoryBridgeHost>({
        currentSceneId: sceneIdNow,
        currentEventIndex: ctx.eventIndex ?? 0,
        currentUseItemId: ctx.useItemId,
        talk: async (roleId, content, _talkName, talkType = 0) => {
          ensureInputBlocked();
          const mod = get().activeMod;
          const rt = get().runtime;
          const sid = String(roleId);
          const ch = mod.characters.find((c) => c.id === sid);
          const storyFixName = mod.jyx2Meta?.storyIdNameFixes?.[sid];
          const name =
            sid === mod.protagonistId
              ? getPartyLeader(rt?.party, mod.protagonistId)?.name || ch?.name || tr('小虾米')
              : storyFixName || ch?.name || tr('角色{sid}', { sid });
          const portraitId = storyFixName
            ? mod.jyx2Meta?.storyIdHeadFixes?.[sid] ?? sid
            : ch?.portraitId ?? sid;
          lastSpeakerMeta = { speakerId: sid, speakerName: name, portraitId };
          await new Promise<void>((resolve) => {
            if (talkType === 2 || talkType === 3) {
              set({
                dialogue: {
                  kind: 'message',
                  text: content,
                  resolve,
                },
              });
            } else {
              set({
                dialogue: {
                  kind: 'talk',
                  speakerId: sid,
                  speakerName: name,
                  portraitId,
                  text: content,
                  side: sid === '0' || sid === mod.protagonistId ? 'right' : 'left',
                  resolve,
                },
              });
            }
          });
          audioEngine.stopVoice();
          set({ dialogue: null });
        },
        askYesNo: async (prompt) => {
          ensureInputBlocked();
          const yes = await new Promise<boolean>((resolve) => {
            set({
              dialogue: {
                kind: 'yesno',
                prompt,
                ...(lastSpeakerMeta ?? {}),
                resolve,
              },
            });
          });
          set({ dialogue: null });
          return yes;
        },
        showSelectPanel: async (roleId, prompt, options) => {
          ensureInputBlocked();
          const mod = get().activeMod;
          const rt = get().runtime;
          const sid = String(roleId);
          const ch = mod.characters.find((c) => c.id === sid);
          const spName =
            sid === mod.protagonistId
              ? getPartyLeader(rt?.party, mod.protagonistId)?.name || ch?.name || tr('小虾米')
              : mod.jyx2Meta?.storyIdNameFixes?.[sid] || ch?.name || lastSpeakerMeta?.speakerName;
          const idx = await new Promise<number>((resolve) => {
            set({
              dialogue: {
                kind: 'choice',
                prompt: prompt || tr('请选择：'),
                options: options.length > 0 ? options : [tr('确定')],
                speakerId: sid,
                speakerName: spName,
                portraitId:
                  (mod.jyx2Meta?.storyIdNameFixes?.[sid]
                    ? mod.jyx2Meta?.storyIdHeadFixes?.[sid] ?? sid
                    : ch?.portraitId) ?? lastSpeakerMeta?.portraitId,
                resolve,
              },
            });
          });
          set({ dialogue: null });
          return idx;
        },
        showMessage: async (msg) => {
          ensureInputBlocked();
          await new Promise<void>((resolve) => {
            set({ dialogue: { kind: 'message', text: msg, resolve } });
          });
          set({ dialogue: null });
        },
        showToast: (msg) => get().pushToast(msg, 'info'),
        showEthics: async () => {
          const pinde = getPartyLeader(get().runtime?.party, get().activeMod.protagonistId)?.pinde ?? 50;
          await luaHost.showMessage(tr('你的道德指数为：{pinde}', { pinde }));
        },
        showRepute: async () => {
          const sw = getPartyLeader(get().runtime?.party, get().activeMod.protagonistId)?.shengwang ?? 0;
          await luaHost.showMessage(tr('你的声望指数为：{sw}', { sw }));
        },
        weiShop: async () => {
          ensureInputBlocked();
          const curSceneId = get().runtime?.sceneId ?? '';
          const shop = get().activeMod.shops.find((sh) => sh.id === curSceneId);
          if (!shop) return;
          await new Promise<void>((resolve) => {
            set({ activeShopId: shop.id, shopResolve: resolve });
          });
          set({ activeShopId: null, shopResolve: null });
        },
        openShop: async (shopId) => {
          ensureInputBlocked();
          await get().openShopById(String(shopId));
        },
        tryBattle: async (battleId) => {
          ensureInputBlocked();
          const { activeMod, runtime } = get();
          const bDef = activeMod.battles.find((b) => b.id === String(battleId));
          if (!bDef || !runtime) return false;
          capturePreBattleBgm();
          const outcome = await initBattleSession(bDef, get, set);
          if (epoch !== storySessionEpoch) throw new StaleStorySessionError();
          const curScene = get().getCurrentScene();
          const fallbackBgm = resolveFallbackBgm(get().activeMod, curScene);
          restorePreBattleBgm(fallbackBgm);
          return outcome === 'victory';
        },
        tryDynamicBattle: async (cfg) => {
          ensureInputBlocked();
          const { activeMod, runtime } = get();
          if (!runtime) return 'defeat';
          const arena = resolveDynamicBattleArena(activeMod, cfg.mapScene, runtime.sceneId, cfg.battleId);
          const charSet = new Set(activeMod.characters.map((c) => c.id));
          const fallbackCid = activeMod.characters[1]?.id ?? activeMod.characters[0]?.id ?? '1';
          const enemies = (cfg.enemies ?? [])
            .map((e) => ({
              characterId: charSet.has(String(e.characterId)) ? String(e.characterId) : fallbackCid,
              levelOverride:
                typeof e.level === 'number' && Number.isFinite(e.level) && e.level > 0
                  ? Math.round(e.level)
                  : undefined,
              ...dynamicEnemyOverrides(e),
            }))
            .filter((e) => e.characterId);
          const dynBattle: BattleDef = {
            id: cfg.battleId != null && String(cfg.battleId).trim() !== '' ? String(cfg.battleId) : '9999',
            name: cfg.name || arena.name || tr('随机江湖试炼'),
            sceneId: arena.sceneId,
            battleSceneGltfUrl: arena.battleSceneGltfUrl,
            battleSceneMetaUrl: arena.battleSceneMetaUrl,
            shadowOnlyNodePaths: arena.shadowOnlyNodePaths,
            ...((cfg.fixedCamera ?? arena.fixedCamera) ? { fixedCamera: true } : {}),
            bgmId: String(cfg.music ?? arena.bgmId ?? 22),
            canRetreat: cfg.canRetreat ?? false,
            maxPartySize: Math.max(1, Math.min(30, Math.round(cfg.maxPartySize ?? getModRules().maxBattlePartySize))),
            ...(cfg.teamMates?.length ? { teamMates: cfg.teamMates.map(String) } : {}),
            ...(cfg.autoTeamMates?.length ? { autoTeamMates: cfg.autoTeamMates.map(String) } : {}),
            enemies: enemies.length > 0 ? enemies : [{ characterId: fallbackCid }],
            rewardExp: Math.max(0, Math.round(cfg.exp ?? 400)),
            rewardSilver: 0,
            rewardItems: [],
          };
          capturePreBattleBgm();
          const outcome = await initBattleSession(dynBattle, get, set, cfg.playback);
          if (epoch !== storySessionEpoch) throw new StaleStorySessionError();
          const curScene = get().getCurrentScene();
          const fallbackBgm = resolveFallbackBgm(get().activeMod, curScene);
          restorePreBattleBgm(fallbackBgm);
          return outcome;
        },
        getRoleConfig: (roleId) => {
          const ch = get().activeMod.characters.find((c) => c.id === String(roleId));
          if (!ch) return null;
          return {
            id: Number(ch.id) || roleId,
            name: ch.name,
            level: ch.level,
            maxHp: ch.maxHp,
            maxMp: ch.maxMp,
            skills: ch.skills,
          };
        },
        getItemName: (itemId) => {
          const it = get().activeMod.items.find((i) => i.id === String(itemId));
          return it?.name ?? tr('物品{itemId}', { itemId });
        },
        autoSave: () => {
          void get()
            .saveToSlot('autosave', '自动存档')
            .catch((err) => {
              console.warn('[save] autosave failed:', err);
            });
        },
        playVideo: (path, opts) => playModVideo(path, opts),
        openPanel: (panelId, params) => get().openCustomPanel(panelId, params),
        closePanel: (panelId, result) => get().closeCustomPanel(panelId, result),
        darkScene: async () => {
          ensureInputBlocked();
          if (get().screenDark) return;
          set({ screenDark: true });
          await new Promise((r) => setTimeout(r, 750));
        },
        lightScene: async () => {
          ensureInputBlocked();
          if (!get().screenDark) return;
          set({ screenDark: false });
          await new Promise((r) => setTimeout(r, 750));
        },
        screenVignette: (on) => set({ screenVignette: on }),
        openScene: async (sid) => {
          const targetId = String(sid);
          const sc = get().activeMod.scenes.find((s) => s.id === targetId);
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    flags: {
                      ...s.runtime.flags,
                      [`SceneEntraceCondition_${targetId}`]: 0,
                    },
                  },
                }
              : s
          );
          if (sc) get().pushToast(tr('大地图开启新地点：【{name}】', { name: tMod(sc.name) }), 'success');
        },
        showEndScene: async (opts) => {
          ensureInputBlocked();
          if (opts?.bgm) {
            audioEngine.playBgm(String(opts.bgm));
          }
          if (opts?.sfx === false) {
            // MOD disabled default victory fanfare (e.g. using custom ending BGM)
          } else if (typeof opts?.sfx === 'string' && opts.sfx.trim()) {
            audioEngine.playClip(opts.sfx);
          } else {
            audioEngine.playSfx('victory');
          }
          const returnToTitleOnly = opts?.returnToTitleOnly ?? true;
          await new Promise<void>((resolve) => {
            set({
              ending: {
                title: opts?.title ?? tr('十四天书归位 · 功德圆满'),
                summary:
                  opts?.summary ??
                  tr('你集齐十四部天书，击败江湖群雄登上武林至高殿堂，一段传奇终于落幕！'),
                endingKind: opts?.endingKind ?? 'good',
                seal: opts?.seal,
                lines: opts?.lines,
                footer: opts?.footer,
                hideDefaultStats: opts?.hideDefaultStats,
                hideDefaultFooter: opts?.hideDefaultFooter,
                scroll: opts?.scroll,
                scrollDurationMs: opts?.scrollDurationMs,
                returnToTitleOnly,
                resolve,
              },
            });
          });
          set({ ending: null });
          if (returnToTitleOnly) {
            get().exitToTitle();
          }
        },
        backToMainMenu: () => {
          get().exitToTitle();
        },
        playMusic: (id) => audioEngine.playBgm(String(id)),
        changeMMapMusic: (id) => {
          const scId = get().runtime?.sceneId;
          if (!scId) return;
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    leaveMusicOverride: {
                      ...s.runtime.leaveMusicOverride,
                      [scId]: String(id),
                    },
                  },
                }
              : s
          );
        },
        playWave: (id) => audioEngine.playWave(id),
        waitSeconds: async (sec) => {
          ensureInputBlocked();
          const ms = Math.round(Math.max(0, sec) * 1000);
          set({ cutsceneWaitActive: true });
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              if (cutsceneWaitResolver === finish) cutsceneWaitResolver = null;
              set({ cutsceneWaitActive: false });
              resolve();
            };
            cutsceneWaitResolver = finish;
            const timer = setTimeout(finish, ms);
          });
        },
        setRoleFace: (dir) => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'face', dir },
            ],
          }));
        },
        cameraFollow: (objPath) => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'camera_follow', targetPath: objPath },
            ],
          }));
        },
        cameraFollowPlayer: () => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'camera_follow', targetPath: '' },
            ],
          }));
        },
        walkFromTo: async (fromName, toName) => {
          ensureInputBlocked();
          const curScene = get().getCurrentScene();
          const timeoutMs = curScene?.isWorldMap ? 60_000 : 15_000;
          await enqueueAsyncCmd({ type: 'walk_from_to', fromName, toName }, timeoutMs);
        },
        playTimeline: (name, playMode, isMovePlayer, tagRole, speed, simple) => {
          ensureInputBlocked();
          ctx.onTimelinePlayed?.();
          const command = { type: 'timeline' as const, name, isMovePlayer, tagRole, speed, simple };
          set({ isTimelineActive: !simple || simple.hideUI });
          if (playMode === 1) return enqueueAsyncCmd({ ...command, waitForEnd: true }, 120_000);
          set((s) => ({
            cutsceneQueue: [...s.cutsceneQueue, { id: nextCutsceneCmdId++, ...command }],
          }));
        },
        stopTimeline: (name) => {
          set((s) => ({
            isTimelineActive: false,
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'stop_timeline', name },
            ],
          }));
        },
        movePlayer: (targetName, parentPath, targetObj) => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'move', targetName, parentPath, targetObj },
            ],
          }));
        },
        switchRoleAnimation: (rolePath, animPath, scene) => {
          if (!rolePath || rolePath === 'PLAYER') {
            ctx.onPlayerAnimSwitched?.();
          } else {
            const rt = get().runtime;
            if (!rt) return;
            const target = scene || rt.sceneId;
            set({ runtime: {
              ...rt,
              sceneRoleAnimations: { ...rt.sceneRoleAnimations, [target + ':' + rolePath]: animPath },
            } });
            if (target !== rt.sceneId) return;
          }
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'switch_anim', rolePath, animPath, scene },
            ],
          }));
        },
        addItem: (itemId, count, showHint) => {
          const sid = String(itemId);
          const itemDef = get().activeMod.items.find((i) => i.id === sid);
          set((s) => {
            if (!s.runtime) return s;
            let nextSilver = s.runtime.silver;
            let nextInv = s.runtime.inventory;
            if (sid === moneyItemId) {
              nextSilver = Math.max(0, nextSilver + count);
            }
            if (count > 0) {
              nextInv = addInventoryItem(nextInv, sid, count);
            } else if (count < 0) {
              nextInv = removeInventoryItem(nextInv, sid, Math.abs(count)).inventory;
            }
            return {
              runtime: { ...s.runtime, silver: nextSilver, inventory: nextInv },
            };
          });
          if (showHint && count > 0) {
            audioEngine.playSfx('chest');
            get().pushToast(tr('获得【{val}】 × {count}', { val: itemDef?.name ? tMod(itemDef.name) : tr('物品{sid}', { sid }), count }), 'success');
          } else if (showHint && count < 0) {
            get().pushToast(tr('失去【{val}】 × {num}', { val: itemDef?.name ? tMod(itemDef.name) : tr('物品{sid}', { sid }), num: Math.abs(count) }), 'info');
          }
        },
        haveItem: (itemId) => {
          const sid = String(itemId);
          const moneyItemId = get().activeMod.jyx2Meta?.moneyItemId ?? '174';
          if (sid === moneyItemId) return (get().runtime?.silver ?? 0) > 0;
          return Boolean(get().runtime?.inventory.some((i) => i.itemId === sid && i.count > 0));
        },
        useItemMatch: (itemId) => {
          return ctx.useItemId === String(itemId);
        },
        join: (roleId, showHint) => {
          const sid = String(roleId);
          const { activeMod, runtime } = get();
          if (!runtime || runtime.party.some((p) => p.characterId === sid)) return;
          const def = activeMod.characters.find((c) => c.id === sid);
          if (!def) return;
          const baseRole = runtime.allRoles[sid]
            ? {
                ...runtime.allRoles[sid],
                skills: runtime.allRoles[sid].skills.map((sk) => ({ ...sk })),
              }
            : createRoleInstance(def);
          // JYX2's JoinWithoutHint revives a stored companion at 1 HP. The
          // StoryBridge passes this distinction through showHint=false.
          if (!showHint && baseRole.hp <= 0) baseRole.hp = 1;
          let nextInv = runtime.inventory;
          const joinedKey = `joined_items_${sid}`;
          const npcExtraKey = `npc_items_${sid}`;
          const nextFlags = { ...runtime.flags };
          if (!nextFlags[joinedKey]) {
            if (def.items?.length) {
              for (const entry of def.items) {
                if (entry.count > 0) {
                  nextInv = addInventoryItem(nextInv, entry.itemId, entry.count);
                }
              }
            }
            nextFlags[joinedKey] = true;
          }
          // Items given to the role while away (`NPCAddItem`): JYX2 hands role.Items over on every join.
          const extraRaw = nextFlags[npcExtraKey];
          if (typeof extraRaw === 'string' && extraRaw) {
            try {
              const extras = JSON.parse(extraRaw) as Array<{ itemId: string; count: number }>;
              for (const entry of extras) {
                if (entry.count > 0) {
                  nextInv = addInventoryItem(nextInv, entry.itemId, entry.count);
                }
              }
            } catch {
              // ignore malformed stored array
            }
          }
          delete nextFlags[npcExtraKey];
          set({
            runtime: {
              ...runtime,
              inventory: nextInv,
              flags: nextFlags,
              allRoles: { ...runtime.allRoles, [sid]: { ...baseRole } },
              party: [...runtime.party, baseRole],
            },
          });
          if (showHint) {
            audioEngine.playSfx('levelup');
            get().pushToast(tr('【{name}】加入了队伍！', { name: tMod(def.name) }), 'success');
          }
        },
        leave: (roleId, showHint) => {
          const sid = String(roleId);
          const { activeMod, modExtensionRuntime } = get();
          const ch = activeMod.characters.find((c) => c.id === sid);
          let leftRole: RoleInstance | undefined;
          set((s) => {
            if (!s.runtime) return s;
            const leaving = s.runtime.party.find((p) => p.characterId === sid);
            leftRole = leaving;
            const out = leaving ? unequipForLeave(leaving, s.runtime.itemOwners) : null;
            const nextAll = out ? { ...s.runtime.allRoles, [sid]: out.role } : s.runtime.allRoles;
            return {
              runtime: {
                ...s.runtime,
                allRoles: nextAll,
                itemOwners: out?.owners ?? s.runtime.itemOwners,
                party: s.runtime.party.filter((p) => p.characterId !== sid),
              },
            };
          });
          if (leftRole) emitUnequipForLeave(leftRole, activeMod, modExtensionRuntime);
          if (showHint && ch) get().pushToast(tr('【{name}】离开了队伍', { name: tMod(ch.name) }), 'info');
        },
        inTeam: (roleId) => {
          const wanted = String(roleId);
          return Boolean(
            get().runtime?.party.some((member) => String(member.characterId) === wanted)
          );
        },
        teamIsFull: () => (get().runtime?.party.length ?? 0) >= getModRules().maxTeamSize,
        getTeamMembersCount: () => get().runtime?.party.length ?? 0,
        getTeamTotalLevel: () =>
          (get().runtime?.party ?? []).reduce((sum, r) => sum + r.level, 0),
        getTeamMaxLevel: () =>
          Math.max(1, ...(get().runtime?.party ?? []).map((r) => r.level)),
        judgeFemaleInTeam: () =>
          Boolean(get().runtime?.party.some((p) => sexKind(p.sex) === 'female')),
        allLeave: () => {
          const { activeMod, modExtensionRuntime } = get();
          const leftRoles: RoleInstance[] = [];
          set((s) => {
            if (!s.runtime) return s;
            const nextAll = { ...s.runtime.allRoles };
            let owners = s.runtime.itemOwners;
            for (const m of s.runtime.party.slice(1)) {
              leftRoles.push(m);
              const out = unequipForLeave(m, owners);
              nextAll[m.characterId] = out.role;
              owners = out.owners;
            }
            return {
              runtime: {
                ...s.runtime,
                allRoles: nextAll,
                itemOwners: owners,
                party: s.runtime.party.slice(0, 1),
              },
            };
          });
          for (const m of leftRoles) emitUnequipForLeave(m, activeMod, modExtensionRuntime);
        },
        rest: () => {
          const { activeMod, runtime, modExtensionRuntime } = get();
          if (!runtime) return;
          audioEngine.playSfx('heal');
          set({
            runtime: {
              ...runtime,
              party: restParty(runtime.party, activeMod, 'rest', modExtensionRuntime),
            },
          });
        },
        restFight: () => {
          const { activeMod, runtime, modExtensionRuntime } = get();
          if (!runtime) return;
          audioEngine.playSfx('heal');
          set({
            runtime: {
              ...runtime,
              party: restParty(runtime.party, activeMod, 'restFight', modExtensionRuntime),
            },
          });
        },
        restTeam: () => {
          const { activeMod, runtime, modExtensionRuntime } = get();
          if (!runtime) return;
          audioEngine.playSfx('heal');
          set({
            runtime: {
              ...runtime,
              party: restParty(runtime.party, activeMod, 'restTeam', modExtensionRuntime),
            },
          });
        },
        zeroAllMp: () => {
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    party: s.runtime.party.map((r) => ({ ...r, mp: 0 })),
                  },
                }
              : s
          );
        },
        getMoneyCount: () => get().runtime?.silver ?? 0,
        judgeMoney: (n) => (get().runtime?.silver ?? 0) >= n,
        addEthics: (v) => {
          mutatePartyRole(0, (r) => {
            r.pinde = Math.max(0, Math.min(100, r.pinde + v));
          });
          if (v !== 0) get().pushToast(tr('道德{val} {num}', { val: v >= 0 ? tr('增加') : tr('减少'), num: Math.abs(v) }), 'info');
        },
        addRepute: (v) => {
          mutatePartyRole(0, (r) => {
            r.shengwang = Math.max(0, Math.min(999, r.shengwang + v));
          });
          if (v !== 0) get().pushToast(tr('声望{val} {num}', { val: v >= 0 ? tr('增加') : tr('减少'), num: Math.abs(v) }), 'info');
        },
        judgeEthics: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).pinde
            : 50;
          return v >= low && v <= high;
        },
        judgeAttack: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.attack ?? 20;
          return v >= low && v <= high;
        },
        judgeIQ: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.iq ?? 50;
          return v >= low && v <= high;
        },
        judgeHeal: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).heal
            : 0;
          return v >= low && v <= high;
        },
        judgeQuanzhang: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).quanzhang
            : 0;
          return v >= low && v <= high;
        },
        judgeYujian: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).yujian
            : 0;
          return v >= low && v <= high;
        },
        judgeQimen: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).qimen
            : 0;
          return v >= low && v <= high;
        },
        judgeDefence: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).defence
            : 0;
          return v >= low && v <= high;
        },
        judgeWch: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).wuxuechangshi
            : 0;
          return v >= low && v <= high;
        },
        judgeAttackPoison: (rid, low, high) => {
          const r = findPartyOrDef(rid);
          const v = r
            ? getEffectiveStats('characterId' in r ? r : createRoleInstance(r), buildItemMap(get().activeMod), get().modExtensionRuntime).attackPoison
            : 0;
          return v >= low && v <= high;
        },
        judgeSexual: (sex) =>
          normalizeSex(getPartyLeader(get().runtime?.party, get().activeMod.protagonistId)?.sex) === Math.trunc(sex),
        getRoleLevel: (rid) => findPartyOrDef(rid)?.level ?? 1,
        addLevelReturnUper: (rid, delta) => {
          let actual = 0;
          const hooks = get().modExtensionRuntime;
          mutatePartyRole(rid, (r) => {
            const prev = r.level;
            const maxLv = hooks?.hasHook('rpg.getMaxLevel')
              ? Math.max(1, Math.floor(Number(hooks.invokeHookSync('rpg.getMaxLevel', { role: r }, () => 30)) || 30))
              : 30;
            r.level = Math.max(1, Math.min(maxLv, r.level + delta));
            actual = r.level - prev;
          });
          return actual;
        },
        addExp: (rid, v, showHint) => {
          const { activeMod: mod, modExtensionRuntime, runtime } = get();
          let craftedInv: InventoryEntry[] | null = null;
          const craftLogs: string[] = [];
          mutatePartyRole(rid, (r) => {
            const curInv = craftedInv ?? runtime?.inventory ?? [];
            const res = applyExpAndLevelUp(r, v, mod, curInv, modExtensionRuntime);
            Object.assign(r, res.role);
            if (res.craftedItems.length > 0) {
              const crafted = applyCraftedItemsToInventory(curInv, res.craftedItems, r.name, mod);
              craftedInv = crafted.inventory;
              craftLogs.push(...crafted.logs);
            }
            if (showHint && res.logs.length > 0 && isInParty(rid)) {
              const first = res.logs[0];
              const important = res.logs.slice(1).filter((msg) => msg && msg !== first);
              get().pushToast(first, 'success');
              for (const msg of important) {
                get().pushToast(msg, 'success');
              }
            }
          });
          if (craftedInv) {
            set((s) => (s.runtime ? { runtime: { ...s.runtime, inventory: craftedInv! } } : s));
            if (isInParty(rid)) {
              for (const msg of craftLogs) get().pushToast(msg, 'success');
            }
          }
        },
        addHp: (rid, v, showHint = true) => {
          const name = (() => { const n = findPartyOrDef(rid)?.name; return n ? tMod(n) : tr('角色'); })();
          const itemsById = buildItemMap(get().activeMod);
          const hooks = get().modExtensionRuntime;
          mutatePartyRole(rid, (r) => {
            const cap = getModRules().attrCaps.maxHp;
            r.maxHp = Math.min(cap, Math.max(1, r.maxHp + v));
            const effMaxHp = Math.max(r.maxHp, getEffectiveStats(r, itemsById, hooks).maxHp);
            r.hp = Math.min(effMaxHp, Math.max(0, r.hp + v));
          });
          if (showHint && v !== 0 && isInParty(rid)) {
            get().pushToast(tr('{name} 生命上限{val}{v}', { name, val: v >= 0 ? '+' : '', v }), v >= 0 ? 'success' : 'warn');
          }
        },
        addMp: (rid, v, showHint = true) => {
          const name = (() => { const n = findPartyOrDef(rid)?.name; return n ? tMod(n) : tr('角色'); })();
          const itemsById = buildItemMap(get().activeMod);
          const hooks = get().modExtensionRuntime;
          mutatePartyRole(rid, (r) => {
            r.maxMp = clampAttr('maxMp', r.maxMp + v);
            const effMaxMp = Math.max(r.maxMp, getEffectiveStats(r, itemsById, hooks).maxMp);
            r.mp = Math.min(effMaxMp, Math.max(0, r.mp + v));
          });
          if (showHint && v !== 0 && isInParty(rid)) {
            get().pushToast(tr('{name} 内力上限{val}{v}', { name, val: v >= 0 ? '+' : '', v }), v >= 0 ? 'success' : 'warn');
          }
        },
        addAttack: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.attack = clampAttr('attack', r.attack + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('攻击力 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addDefence: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.defence = clampAttr('defence', r.defence + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('防御力 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addSpeed: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.qinggong = clampAttr('qinggong', r.qinggong + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('轻功 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addHeal: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.heal = clampAttr('heal', r.heal + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('医疗 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addQuanzhang: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.quanzhang = clampAttr('quanzhang', r.quanzhang + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('拳掌 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addYujian: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.yujian = clampAttr('yujian', r.yujian + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('御剑 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addShuadao: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.shuadao = clampAttr('shuadao', r.shuadao + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('耍刀 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addAnqi: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.anqi = clampAttr('anqi', r.anqi + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('暗器 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addQimen: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.qimen = clampAttr('qimen', r.qimen + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('特殊兵器 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addWuchang: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.wuxuechangshi = clampAttr('wuxuechangshi', r.wuxuechangshi + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('武学常识 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addAptitude: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.iq = clampAttr('iq', r.iq + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('资质 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addAttackPoison: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.attackPoison = clampAttr('attackPoison', r.attackPoison + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('带毒 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addAntiPoison: (rid, v) => {
          mutatePartyRole(rid, (r) => {
            r.antiPoison = clampAttr('antiPoison', r.antiPoison + v);
          });
          if (v !== 0 && isInParty(rid)) get().pushToast(tr('抗毒 {val}{v}', { val: v >= 0 ? '+' : '', v }), 'success');
        },
        addAttr: (rid, attr, v, disp) => {
          const ATTR_MAP: Record<string, string> = {
            Attack: 'attack',
            Defence: 'defence',
            Qinggong: 'qinggong',
            Speed: 'qinggong',
            MaxHp: 'maxHp',
            Hp: 'hp',
            MaxMp: 'maxMp',
            Mp: 'mp',
            Heal: 'heal',
            UsePoison: 'usePoison',
            DePoison: 'dePoison',
            AntiPoison: 'antiPoison',
            Quanzhang: 'quanzhang',
            Yujian: 'yujian',
            Shuadao: 'shuadao',
            Qimen: 'qimen',
            Anqi: 'anqi',
            Wuxuechangshi: 'wuxuechangshi',
            Pinde: 'pinde',
            Shengwang: 'shengwang',
            Iq: 'iq',
            IQ: 'iq',
            AttackPoison: 'attackPoison',
            Tili: 'tili',
          };
          const mapped = ATTR_MAP[attr] ?? attr;
          const roleName = (() => { const n = findPartyOrDef(rid)?.name; return n ? tMod(n) : tr('侠客'); })();
          mutatePartyRole(rid, (r) => {
            const rec = r as unknown as Record<string, unknown>;
            if (typeof rec[mapped] === 'number') {
              const next = (rec[mapped] as number) + v;
              const rules = getModRules();
              const key = mapped as keyof typeof rules.attrCaps;
              if (key in rules.attrCaps) {
                rec[mapped] = Math.max(rules.attrMins[key], Math.min(rules.attrCaps[key], next));
              } else if (mapped === 'hp') {
                const effMaxHp = Math.max(r.maxHp, getEffectiveStats(r, buildItemMap(get().activeMod), get().modExtensionRuntime).maxHp);
                rec[mapped] = Math.max(0, Math.min(effMaxHp, next));
              } else if (mapped === 'mp') {
                const effMaxMp = Math.max(r.maxMp, getEffectiveStats(r, buildItemMap(get().activeMod), get().modExtensionRuntime).maxMp);
                rec[mapped] = Math.max(0, Math.min(effMaxMp, next));
              } else {
                rec[mapped] = next;
              }
            }
          });
          if (disp && isInParty(rid)) {
            get().pushToast(
              `${roleName}${tMod(disp)}${v >= 0 ? tr('增加') : tr('减少')}${Math.abs(v)}`,
              v >= 0 ? 'success' : 'warn'
            );
          }
        },
        learnMagic2: (rid, magicId, noDisplay) => {
          const mid = String(magicId);
          const skDef = get().activeMod.skills.find((s) => s.id === mid);
          const inTeam = get().runtime?.party.some((p) => p.characterId === String(rid));
          const roleName = (() => { const n = findPartyOrDef(rid)?.name; return n ? tMod(n) : tr('侠客'); })();
          const skillExists = (id: string) => get().activeMod.skills.some((s) => s.id === id);
          const cur = currentRoleOf(rid);
          if (!cur) return;
          // Hooks run outside `set` so MOD code may call `sdk.state.*` safely.
          const res = learnMagicOnRole(cur, mid, { source: 'story', hooks: get().modExtensionRuntime }, skillExists);
          if (res.ok) mutatePartyRole(rid, (r) => Object.assign(r, res.role, { characterId: r.characterId }));
          if (!res.ok) {
            if (res.reason && noDisplay !== 0 && inTeam) get().pushToast(res.reason, 'warn');
            return;
          }
          if (noDisplay !== 0 && inTeam && skDef) {
            get().pushToast(
              res.log ?? tr('{roleName}习得武学【{name}】！', { roleName, name: tMod(skDef.name) }),
              'success'
            );
          }
        },
        setOneMagic: (rid, idx, magicId, level) => {
          const mid = String(magicId);
          const cur = currentRoleOf(rid);
          if (!cur) return;
          // JYX2 writes an existing Wugong slot and rejects an out-of-range
          // index.  Do not let the TS helper grow the skill array here.
          const slot = Math.trunc(Number(idx) || 0);
          if (slot < 0 || slot >= cur.skills.length) return;
          const res = learnMagicOnRole(cur, mid, {
            source: 'setOneMagic',
            hooks: get().modExtensionRuntime,
            slotIndex: slot,
            setLevel: level,
          });
          if (res.ok) mutatePartyRole(rid, (r) => Object.assign(r, res.role, { characterId: r.characterId }));
        },
        setPersonMpPro: (rid, val) =>
          mutatePartyRole(rid, (r) => {
            r.mpType = val === 0 ? 'yin' : val === 1 ? 'yang' : 'harmony';
          }),
        setSexual: (rid, val) =>
          mutatePartyRole(rid, (r) => {
            r.sex = normalizeSex(val);
          }),
        setOneUsePoi: (rid, val) =>
          mutatePartyRole(rid, (r) => {
            r.usePoison = val;
          }),
        npcGetItem: (rid, itemId, count) => {
          const sidItem = String(itemId);
          const sidRole = String(rid);
          if (rid === 0 || get().runtime?.party.some((p) => p.characterId === sidRole)) {
            luaHost.addItem(itemId, count, rid === 0);
            return;
          }
          set((s) => {
            if (!s.runtime) return s;
            const flagKey = `npc_items_${sidRole}`;
            let list: Array<{ itemId: string; count: number }> = [];
            const raw = s.runtime.flags[flagKey];
            if (typeof raw === 'string' && raw) {
              try {
                list = JSON.parse(raw) as Array<{ itemId: string; count: number }>;
              } catch {
                list = [];
              }
            }
            const idx = list.findIndex((e) => e.itemId === sidItem);
            if (idx >= 0) {
              list[idx] = { ...list[idx], count: Math.max(0, list[idx].count + count) };
            } else if (count > 0) {
              list.push({ itemId: sidItem, count });
            }
            list = list.filter((e) => e.count > 0);
            return {
              runtime: {
                ...s.runtime,
                flags: { ...s.runtime.flags, [flagKey]: JSON.stringify(list) },
              },
            };
          });
        },
        roleUseItem: (rid, itemId) => {
          const { activeMod, modExtensionRuntime } = get();
          const item = activeMod.items.find((i) => i.id === String(itemId));
          if (!item) return;
          mutatePartyRole(rid, (r) => {
            const res = useItemOnRole(r, item, activeMod, modExtensionRuntime);
            Object.assign(r, res.role);
          });
        },
        roleUnequipItem: (rid, itemId) => {
          const sidItem = String(itemId);
          const sidRole = String(rid);
          const { activeMod, modExtensionRuntime } = get();
          const item = activeMod.items.find((i) => i.id === sidItem);
          let slot: 'weapon' | 'armor' | 'manual' | null = null;
          let targetRole: RoleInstance | undefined;
          mutatePartyRole(rid, (r) => {
            if (r.weaponId === sidItem) {
              r.weaponId = undefined;
              slot = 'weapon';
            }
            if (r.armorId === sidItem) {
              r.armorId = undefined;
              slot = 'armor';
            }
            if (r.xiulianItemId === sidItem) {
              r.xiulianItemId = undefined;
              slot = 'manual';
            }
            targetRole = { ...r };
          });
          set((s) => {
            if (!s.runtime) return s;
            const nextOwners = { ...s.runtime.itemOwners };
            if (nextOwners[sidItem] === sidRole) {
              delete nextOwners[sidItem];
            }
            return { runtime: { ...s.runtime, itemOwners: nextOwners } };
          });
          if (slot && item && targetRole) {
            modExtensionRuntime?.emitHookSync('rpg.onUnequipItem', {
              role: targetRole,
              item,
              slot,
            });
          }
        },
        setFlag: (k, v) =>
          set((s) =>
            s.runtime ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [k]: v } } } : s
          ),
        getFlag: (k) => String(get().runtime?.flags[k] ?? ''),
        setFlagInt: (k, v) =>
          set((s) =>
            s.runtime ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [k]: v } } } : s
          ),
        getFlagInt: (k) => Number(get().runtime?.flags[k] ?? 0) || 0,
        modifyEvent: (
          sc,
          evIdx,
          _canPass,
          _chg,
          iEv,
          uEv,
          eEv,
          p0,
          _p1,
          _p2
        ) => {
          const rt = get().runtime;
          if (!rt) return;
          if (evIdx === -2 && ctx.eventIndex === undefined) return;
          const isCurrentSceneRef = sc === -2;
          const targetSc = sc === -2 ? rt.sceneId : String(sc);
          const targetIdx = evIdx === -2 ? ctx.eventIndex ?? 0 : evIdx;
          const ovKey = getOverrideKey(targetSc, targetIdx);
          const cur = rt.eventOverrides[ovKey] ?? {};
          const nextOv: EventOverride = { ...cur };
          const targetSceneDef = get().activeMod.scenes.find((s) => s.id === targetSc);
          const hasTargetEvent = sceneHasEvent(targetSceneDef, targetIdx);
          const preserveCurrent = isCurrentSceneRef && hasTargetEvent;
          if (iEv !== -2) nextOv.interactiveEventId = iEv === -1 ? '-1' : `lua:${iEv}`;
          else if (!preserveCurrent) nextOv.interactiveEventId = '-1';
          if (uEv !== -2) nextOv.useItemEventId = uEv === -1 ? '-1' : `lua:${uEv}`;
          else if (!preserveCurrent) nextOv.useItemEventId = '-1';
          if (eEv !== -2) nextOv.enterEventId = eEv === -1 ? '-1' : `lua:${eEv}`;
          else if (!preserveCurrent) nextOv.enterEventId = '-1';
          // In jyx2, canPass controls navmesh passability, not visibility. Only hide via explicit ReplaceSceneObject or chest hide.

          const scDef = get().activeMod.scenes.find((s) => s.id === targetSc);
          const targetChest = scDef?.chests.find((c) => c.eventIndex === targetIdx);
          const effInterAfter = nextOv.interactiveEventId ?? targetChest?.eventId ?? '-1';
          const effUseAfter =
            nextOv.useItemEventId ??
            targetChest?.useItemEventId ??
            (targetChest?.isLocked ? '-2' : '-1');
          const isEffectivelyLocked = Boolean(
            effUseAfter && effUseAfter !== '-1' && effUseAfter !== 'lua:-1'
          );
          const shouldOpenChest = Boolean(
            targetChest &&
              (effInterAfter === '-1' || effInterAfter === 'lua:-1') &&
              !isEffectivelyLocked
          );

          set((s) => {
            if (!s.runtime) return s;
            const nextPics =
              p0 !== undefined && p0 !== -2
                ? { ...s.runtime.eventPics, [ovKey]: p0 }
                : s.runtime.eventPics;
            const nextOpenedChests =
              shouldOpenChest && targetChest && !s.runtime.openedChests.includes(targetChest.id)
                ? [...s.runtime.openedChests, targetChest.id]
                : s.runtime.openedChests;
            const nextOpenedChestIds =
              shouldOpenChest &&
              targetChest?.chestId &&
              !s.runtime.openedChestIds.includes(targetChest.chestId)
                ? [...s.runtime.openedChestIds, targetChest.chestId]
                : s.runtime.openedChestIds;
            const nextQueue =
              shouldOpenChest && targetChest && targetSc === s.runtime.sceneId
                ? [
                    ...s.cutsceneQueue,
                    {
                      id: nextCutsceneCmdId++,
                      type: 'open_chest' as const,
                      entityKey: targetChest.id,
                      chestId: targetChest.chestId,
                      displayType: targetChest.displayType ?? ('setOpened' as const),
                      prefabKey: targetChest.prefabKey,
                      targetPath: targetChest.targetNodePaths?.[0],
                    },
                  ]
                : s.cutsceneQueue;
            return {
              cutsceneQueue: nextQueue,
              runtime: {
                ...s.runtime,
                eventPics: nextPics,
                openedChests: nextOpenedChests,
                openedChestIds: nextOpenedChestIds,
                eventOverrides: { ...s.runtime.eventOverrides, [ovKey]: nextOv },
              },
            };
          });
          return pendingStoryYield();
        },
        judgeScenePic: (sc, evIdx, pic) => {
          const rt = get().runtime;
          if (!rt) return false;
          const targetSc = sc === -2 ? rt.sceneId : String(sc);
          const targetIdx = evIdx === -2 ? ctx.eventIndex ?? 0 : evIdx;
          const ovKey = getOverrideKey(targetSc, targetIdx);
          if (ovKey in rt.eventPics) {
            return rt.eventPics[ovKey] === pic;
          }
          const scDef = get().activeMod.scenes.find((s) => s.id === targetSc);
          const npcPic = scDef?.npcs.find((n) => n.eventIndex === targetIdx)?.mapPic;
          return npcPic !== undefined ? npcPic === pic : false;
        },
        judgeEventNum: (evIdx, value) => {
          const rt = get().runtime;
          if (!rt) return false;
          const ov = rt.eventOverrides[getOverrideKey(rt.sceneId, evIdx)];
          const scDef = get().activeMod.scenes.find((s) => s.id === rt.sceneId);
          const defEv =
            scDef?.npcs.find((n) => n.eventIndex === evIdx)?.eventId ??
            scDef?.chests.find((c) => c.eventIndex === evIdx)?.eventId ??
            scDef?.triggers.find((t) => t.eventIndex === evIdx)?.eventId ??
            '-1';
          const cur = ov?.interactiveEventId ?? defEv;
          return cur === `lua:${value}` || (value === -1 && cur === '-1');
        },
        judgePointEventNum: (evIdx, targetEv, _value) => {
          const rt = get().runtime;
          if (!rt) return false;
          const ovKey = getOverrideKey(rt.sceneId, evIdx);
          const ov = rt.eventOverrides[ovKey];
          const scDef = get().activeMod.scenes.find((s) => s.id === rt.sceneId);
          const defEv =
            scDef?.npcs.find((n) => n.eventIndex === evIdx)?.eventId ??
            scDef?.chests.find((c) => c.eventIndex === evIdx)?.eventId ??
            scDef?.triggers.find((t) => t.eventIndex === evIdx)?.eventId ??
            '-1';
          const cur = ov?.interactiveEventId ?? defEv;
          if (targetEv !== -2) {
            return cur === `lua:${targetEv}` || (targetEv === -1 && cur === '-1');
          }
          return false;
        },
        add3EventNum: (sc, evIdx, v1, v2, v3) => {
          const rt = get().runtime;
          if (!rt) return;
          if (evIdx === -2 && ctx.eventIndex === undefined) return;
          const targetSc = sc === -2 ? rt.sceneId : String(sc);
          const targetIdx = evIdx === -2 ? ctx.eventIndex ?? 0 : evIdx;
          const ovKey = getOverrideKey(targetSc, targetIdx);
          const isCurrentSceneRef = sc === -2;
          const scDef = get().activeMod.scenes.find((s) => s.id === targetSc);
          if (isCurrentSceneRef && sceneHasEvent(scDef, targetIdx)) {
            const defaults = findSceneEventDefaults(scDef, targetIdx);
            const current = rt.eventOverrides[ovKey] ?? {};
            const nextOv: EventOverride = {
              ...current,
              interactiveEventId: formatLegacyEventId(
                addLegacyEventDelta(
                  parseLegacyEventId(current.interactiveEventId ?? defaults.interactive),
                  v1
                )
              ),
              useItemEventId: formatLegacyEventId(
                addLegacyEventDelta(parseLegacyEventId(current.useItemEventId ?? defaults.useItem), v2)
              ),
              enterEventId: formatLegacyEventId(
                addLegacyEventDelta(parseLegacyEventId(current.enterEventId ?? defaults.enter), v3)
              ),
            };
            set((s) =>
              s.runtime
                ? {
                    runtime: {
                      ...s.runtime,
                      eventOverrides: { ...s.runtime.eventOverrides, [ovKey]: nextOv },
                    },
                  }
                : s
            );
            return;
          }

          const deltas = [v1, v2, v3];
          const nextCounters = { ...rt.eventCounters };
          for (const [slot, delta] of deltas.entries()) {
            if (delta > 0) {
              const counterKey = `${targetSc}:${targetIdx}:${slot}`;
              nextCounters[counterKey] = (nextCounters[counterKey] ?? 0) + delta;
            }
          }
          // Existing JYX3 scripts used the old aggregate key for the first counter.
          // Keep it as a compatibility alias while storing the three JYX2 slots above.
          if (v1 > 0) {
            nextCounters[ovKey] = (nextCounters[ovKey] ?? 0) + v1;
          }
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    eventCounters: nextCounters,
                  },
                }
              : s
          );
        },
        checkEventCount: (sc, evIdx, targetEv) => {
          const rt = get().runtime;
          if (!rt) return 0;
          if (evIdx === -2 && ctx.eventIndex === undefined) return -1;
          const targetSc = sc === -2 ? rt.sceneId : String(sc);
          const targetIdx = evIdx === -2 ? ctx.eventIndex ?? 0 : evIdx;
          const ovKey = getOverrideKey(targetSc, targetIdx);
          const slotKey = `${targetSc}:${targetIdx}:${targetEv}`;
          if (targetEv >= 0 && slotKey in rt.eventCounters) {
            return rt.eventCounters[slotKey];
          }
          if (targetEv === 0 && ovKey in rt.eventCounters) {
            return rt.eventCounters[ovKey];
          }
          return 0;
        },
        replaceSceneObject: (sc, objPath, stateVal) => {
          const rt = get().runtime;
          if (!rt) return;
          const targetSc = !sc || sc === '' ? rt.sceneId : String(sc);
          const visible = !(stateVal === '' || stateVal === '0' || stateVal === 'false');
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    ...setSceneObjectVisible(s.activeMod, s.runtime, targetSc, objPath, visible),
                  },
                }
              : s
          );
        },
        fixMapObject: (key, val) => {
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    fixObjectFlags: {
                      ...s.runtime.fixObjectFlags,
                      [key]: val,
                    },
                  },
                }
              : s
          );
        },
        openAllScene: () => {
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    flags: Object.fromEntries([
                      ...Object.entries(s.runtime.flags).filter(([key]) => key !== 'openall'),
                      ...get().activeMod.scenes.map((scene) => [
                        `SceneEntraceCondition_${scene.id}`,
                        ['2', '38'].includes(scene.id) ? 2 : ['75', '80'].includes(scene.id) ? 1 : 0,
                      ]),
                    ]),
                  },
                }
              : s
          );
          get().pushToast(tr('天下场景已全数开启！'), 'success');
        },
        judge14BooksPlaced: () => {
          const rt = get().runtime;
          if (!rt) return false;
          const counter = rt.eventCounters[getOverrideKey('82', 999)] ?? 0;
          if (counter >= 14) return true;
          let placed = 0;
          for (let id = 144; id <= 157; id++) {
            const k1 = `83:Dynamic/book${id}`;
            const k2 = `83:Level/Dynamic/book${id}`;
            if (rt.sceneObjectStates[k1] || rt.sceneObjectStates[k2]) placed += 1;
          }
          return placed >= 14;
        },
        askSoftStar: async () => {
          const id = 801 + Math.floor(Math.random() * 19);
          const key = String(id);
          const scripts = get().activeMod.scripts ?? {};
          if (scripts[`events/${key}`] || scripts[key]) {
            await runSubScript(`lua:${key}`);
            return;
          }
          const yes = await luaHost.askYesNo(tr('软体之星木桩：休息可恢复全部体力与气血，是否休息？'));
          if (yes) {
            luaHost.rest();
            await luaHost.showMessage(tr('在小虾米居安稳歇息了一晚，精神饱满！'));
          }
        },
        fightForTop: async () => {
          const heads: Array<[number, string]> = [
            [8, tr('唐文亮来领教阁下的高招。')],
            [21, tr('贫尼定闲愿领教阁下高招。')],
            [23, tr('贫道天门领教阁下高招。')],
            [31, tr('小兄弟，我们再来玩玩。')],
            [32, tr('小兄弟，秃笔翁陪你玩玩。')],
            [43, tr('白某愿领教阁下高招。')],
            [7, tr('何太冲来领教阁下的高招。')],
            [11, tr('杨逍技痒，和少侠玩玩。')],
            [14, tr('韦一笑技痒，和少侠玩玩。')],
            [20, tr('莫某再次领教阁下高招。')],
            [33, tr('小兄弟，黑白子向你讨教。')],
            [34, tr('小兄弟，黄钟公向你讨教。')],
            [10, tr('范某技痒，和少侠玩玩。')],
            [12, tr('老朽技痒，和少侠玩玩。')],
            [19, tr('岳某不才，向少侠挑战。')],
            [22, tr('左冷禅愿领教阁下高招。')],
            [56, tr('黄蓉愿领教阁下高招。')],
            [68, tr('丘处机领教阁下高招。')],
            [13, tr('谢某技痒，和少侠玩玩。')],
            [55, tr('郭靖愿领教阁下高招。')],
            [62, tr('老夫领教少侠高招！')],
            [67, tr('裘千仞来领教阁下的高招。')],
            [70, tr('阿弥陀佛，贫僧愿向少侠挑战。')],
            [71, tr('洪某拜教！')],
            [26, tr('任某来领教阁下的高招。')],
            [57, tr('少侠的确武功高强，我黄老邪来领教领教。')],
            [60, tr('让我老毒物来会会你。')],
            [64, tr('哇！你又学了这么多新奇的功夫。来，来，老顽童陪你玩玩。')],
            [3, tr('苗某向少侠讨教。')],
            [69, tr('不错不错，七公我来领教领教。')],
          ];
          for (let round = 0; round < 5; round++) {
            const picked: number[] = [];
            for (let k = 0; k < 3; k++) {
              let j = Math.floor(Math.random() * 6);
              while (picked.includes(j)) {
                j = Math.floor(Math.random() * 6);
              }
              picked.push(j);
              const idx = round * 6 + j;
              const [roleId, line] = heads[idx];
              await luaHost.talk(roleId, line, '', 0);
              const won = await luaHost.tryBattle(102 + idx);
              if (!won) {
                luaHost.dead();
                return;
              }
            }
            if (round !== 4) {
              await luaHost.talk(70, tr('少侠已连战三场，可先休息再战。'), 'talkname0', 0);
              luaHost.restFight?.();
              await luaHost.darkScene();
              await luaHost.lightScene();
            }
          }
          await luaHost.talk(0, tr('接下来换谁？'), 'talkname0', 1);
          await luaHost.talk(0, '…………', 'talkname0', 1);
          await luaHost.talk(0, tr('没有人了吗？'), 'talkname0', 1);
          await luaHost.talk(
            70,
            tr('如果还没有人要出来向这位少侠挑战，那么这武功天下第一之名，武林盟主之位，就由这位少侠夺得。'),
            'talkname0',
            0
          );
          await luaHost.talk(70, '………………', 'talkname0', 0);
          await luaHost.talk(
            70,
            tr('好，恭喜少侠，这武林盟主之位就由少侠获得，而这把“武林神杖”也由你保管。'),
            'talkname0',
            0
          );
          await luaHost.talk(12, tr('恭喜少侠！'), 'talkname0', 0);
          await luaHost.talk(64, tr('小兄弟，恭喜你！'), 'talkname0', 0);
          await luaHost.talk(
            19,
            tr('好，今年的武林大会到此已圆满结束，希望明年各位武林同道能再到我华山一游。'),
            'talkname0',
            0
          );
          await luaHost.darkScene();
          luaHost.replaceSceneObject('', 'NPC/华山弟子', '');
          luaHost.replaceSceneObject('', 'NPC/battleNPC', '');
          await luaHost.lightScene();
          await luaHost.talk(
            0,
            tr('历经千辛万苦，我终于打败群雄，得到这武林盟主之位及神杖。但是“圣堂”在哪呢？为什么没人告诉我，难道大家都不知道。这会儿又有的找了。'),
            'talkname0',
            1
          );
          luaHost.addItem(143, 1, true);
        },
        checkBookAndRepute: () => {
          const sw = getPartyLeader(get().runtime?.party, get().activeMod.protagonistId)?.shengwang ?? 0;
          if (sw < 200) return false;
          const inv = get().runtime?.inventory ?? [];
          for (let id = 144; id <= 157; id++) {
            if (!inv.some((e) => e.itemId === String(id) && e.count > 0)) return false;
          }
          return true;
        },
        dead: () => {
          const rt = get().runtime;
          const eventIndex = ctx.eventIndex;
          if (rt && eventIndex !== undefined) {
            const key = getOverrideKey(rt.sceneId, eventIndex);
            set((s) =>
              s.runtime
                ? {
                    runtime: {
                      ...s.runtime,
                      eventOverrides: {
                        ...s.runtime.eventOverrides,
                        [key]: {
                          ...s.runtime.eventOverrides[key],
                          interactiveEventId: '-1',
                          useItemEventId: '-1',
                          enterEventId: '-1',
                        },
                      },
                    },
                    gameOver: true,
                  }
                : { gameOver: true }
            );
          } else {
            set({ gameOver: true });
          }
        },
      }, epoch);
      return luaHost;
  },

  invokeCustomLuaApi: async (apiName, args = []) => {
    const epoch = storySessionEpoch;
    const extRt = await ensureModExtensionRuntime(get, set);
    if (epoch !== storySessionEpoch) return undefined;
    if (!extRt || !extRt.hasCustomApi(apiName)) {
      get().pushToast(tr('未找到自定义 API：{apiName}', { apiName }), 'warn');
      return undefined;
    }
    const wasRunning = get().isEventRunning;
    if (!wasRunning) {
      set({ isEventRunning: true });
      customApiLockDepth++;
    }
    try {
      const res = await extRt.callCustomApi(apiName, args);
      if (epoch === storySessionEpoch && get().activeCustomPanel) {
        get().refreshCustomPanel();
      }
      return res;
    } catch (err) {
      if (epoch !== storySessionEpoch) return undefined;
      get().pushToast(tr('自定义 API【{apiName}】异常: {message}', { apiName, message: (err as Error).message }), 'warn');
      return undefined;
    } finally {
      if (!wasRunning) customApiLockDepth = Math.max(0, customApiLockDepth - 1);
      if (!wasRunning && epoch === storySessionEpoch) {
        cutsceneWaitResolver?.();
        cutsceneWaitResolver = null;
        set({
          isEventRunning: false,
          isEventBlockingInput: false,
          isTimelineActive: false,
          cutsceneWaitActive: false,
          dialogue: null,
          screenDark: false,
        });
      }
    }
  },

  runEventById: async (eventId, ctx = {}) => {
    const epoch = storySessionEpoch;
    const set = createSessionSet(epoch);
    const state = get();
    if (state.isEventRunning) return;

    const defer = ctx.deferInputBlock !== false;
    const ensureInputBlocked = () => {
      if (get().isEventRunning && !get().isEventBlockingInput) {
        set({ isEventBlockingInput: true });
      }
    };

    const scripts = state.activeMod.scripts ?? {};
    const graphIds = new Set(state.activeMod.events.map((e) => e.id));
    const parsed = parseEventTriggerRef(eventId, scripts, graphIds);
    if (parsed.kind === 'disabled') return;

    if (parsed.kind === 'api' && parsed.apiName) {
      const apiTrace: EventTraceEntry = {
        id: `api:${parsed.apiName}`,
        eventIndex: ctx.eventIndex,
        sceneId: get().runtime?.sceneId,
        kind: 'api',
      };
      set((s) => ({
        activeEventStack: [...s.activeEventStack, apiTrace],
        lastEventTrace: apiTrace,
      }));
      appendEventTraceLog(set, get, 'start', apiTrace);
      try {
        await get().invokeCustomLuaApi(parsed.apiName, []);
      } finally {
        appendEventTraceLog(set, get, 'end', apiTrace);
        set((s) => ({
          activeEventStack: s.activeEventStack.filter((e) => e !== apiTrace),
        }));
      }
      return;
    }

    // 1. Handle TypeScript event scripts (`events/<key>#<fn>`, `ts:<key>`, or legacy `lua:<key>`)
    if (parsed.kind === 'script' && parsed.scriptKey) {
      if (typeof scripts[parsed.scriptKey] !== 'string') return;

      const scriptTrace: EventTraceEntry = {
        id: eventId,
        scriptKey: parsed.scriptKey,
        exportName: parsed.exportName,
        eventIndex: ctx.eventIndex,
        sceneId: get().runtime?.sceneId,
        kind: 'script',
      };
      let timelinePlayed = false;
      let playerAnimSwitched = false;
      set((s) => ({
        isEventRunning: true,
        ...(defer ? {} : { isEventBlockingInput: true }),
        activeEventStack: [...s.activeEventStack, scriptTrace],
        lastEventTrace: scriptTrace,
      }));
      appendEventTraceLog(set, get, 'start', scriptTrace);

      const storyHost = get()._createLuaBridgeHost({
        eventIndex: ctx.eventIndex,
        useItemId: ctx.useItemId,
        ensureInputBlocked,
        onTimelinePlayed: () => {
          timelinePlayed = true;
        },
        onPlayerAnimSwitched: () => {
          playerAnimSwitched = true;
        },
      });

      try {
        const extRt = await ensureModExtensionRuntime(get, set);
        if (epoch === storySessionEpoch && extRt && !extRt.isDisposed()) {
          await extRt.runEventScript(parsed.scriptKey, storyHost, parsed.exportName);
        }
      } catch (err) {
        if (epoch === storySessionEpoch) {
          get().pushToast(tr('剧情脚本异常: {message}', { message: (err as Error).message }), 'warn');
        }
      } finally {
        // After a session change these belong to the new session's scripts.
        if (epoch === storySessionEpoch) {
          cutsceneWaitResolver?.();
          cutsceneWaitResolver = null;
        }
        appendEventTraceLog(set, get, 'end', scriptTrace);
        set((s) => ({
          isEventRunning: false,
          isEventBlockingInput: false,
          isTimelineActive: false,
          cutsceneWaitActive: false,
          activeEventStack: s.activeEventStack.filter((e) => e !== scriptTrace),
          cutsceneQueue:
            timelinePlayed || playerAnimSwitched
              ? [...s.cutsceneQueue, { id: nextCutsceneCmdId++, type: 'stop_timeline' }]
              : s.cutsceneQueue,
          dialogue: null,
          screenDark: false,
        }));
      }
      return;
    }

    // 2. Visual Node Graph event
    const graph = state.activeMod.events.find((e) => e.id === eventId);
    if (!graph) return;

    const graphTrace: EventTraceEntry = {
      id: eventId,
      eventIndex: ctx.eventIndex,
      sceneId: get().runtime?.sceneId,
      kind: 'eventGraph',
    };
    set((s) => ({
      isEventRunning: true,
      ...(defer ? {} : { isEventBlockingInput: true }),
      activeEventStack: [...s.activeEventStack, graphTrace],
      lastEventTrace: graphTrace,
    }));
    appendEventTraceLog(set, get, 'start', graphTrace);

    const bridge: EventRuntimeBridge = bindToStorySession<EventRuntimeBridge>({
      talk: async (speakerId, speakerName, text) => {
        ensureInputBlocked();
        const mod = get().activeMod;
        const rt = get().runtime;
        const ch = mod.characters.find((c) => c.id === speakerId);
        const resolvedName =
          speakerName ||
          (speakerId === mod.protagonistId ? getPartyLeader(rt?.party, mod.protagonistId)?.name : undefined) ||
          ch?.name ||
          tr('江湖人');
        const portraitId = ch?.portraitId ?? '0';
        await new Promise<void>((resolve) => {
          set({
            dialogue: {
              kind: 'talk',
              speakerId,
              speakerName: resolvedName,
              portraitId,
              text,
              side: speakerId === mod.protagonistId ? 'right' : 'left',
              resolve,
            },
          });
        });
        set({ dialogue: null });
      },
      choice: async (prompt, options) => {
        ensureInputBlocked();
        const picked = await new Promise<number>((resolve) => {
          set({
            dialogue: { kind: 'choice', prompt, options, resolve },
          });
        });
        set({ dialogue: null });
        return picked;
      },
      askYesNo: async (prompt) => {
        ensureInputBlocked();
        const yes = await new Promise<boolean>((resolve) => {
          set({
            dialogue: { kind: 'yesno', prompt, resolve },
          });
        });
        set({ dialogue: null });
        return yes;
      },
      showMessage: async (message) => {
        ensureInputBlocked();
        await new Promise<void>((resolve) => {
          set({
            dialogue: { kind: 'message', text: message, resolve },
          });
        });
        set({ dialogue: null });
      },
      startBattle: async (battleId) => {
        ensureInputBlocked();
        const { activeMod, runtime } = get();
        const battleDef = activeMod.battles.find((b) => b.id === battleId);
        if (!battleDef || !runtime) return 'defeat';
        const outcome = await initBattleSession(battleDef, get, set);
        if (epoch !== storySessionEpoch) throw new StaleStorySessionError();
        const scene = get().getCurrentScene();
        audioEngine.playBgm(resolveFallbackBgm(get().activeMod, scene));
        return outcome;
      },
      addItem: (itemId, count) => {
        set((s) =>
          s.runtime
            ? {
                runtime: {
                  ...s.runtime,
                  inventory: addInventoryItem(s.runtime.inventory, itemId, count),
                },
              }
            : s
        );
      },
      removeItem: (itemId, count) => {
        const rt = get().runtime;
        if (!rt) return false;
        const res = removeInventoryItem(rt.inventory, itemId, count);
        if (res.ok) {
          set({ runtime: { ...rt, inventory: res.inventory } });
        }
        return res.ok;
      },
      hasItem: (itemId, minCount) => {
        const rt = get().runtime;
        if (!rt) return false;
        const found = rt.inventory.find((i) => i.itemId === itemId);
        return (found?.count ?? 0) >= minCount;
      },
      joinTeam: (characterId) => {
        const { activeMod, runtime } = get();
        if (!runtime) return;
        if (runtime.party.some((p) => p.characterId === characterId)) return;
        const def = activeMod.characters.find((c) => c.id === characterId);
        if (!def) return;
        const role = structuredClone(runtime.allRoles[characterId] ?? createRoleInstance(def));
        audioEngine.playSfx('levelup');
        set({
          runtime: {
            ...runtime,
            allRoles: { ...runtime.allRoles, [characterId]: { ...role } },
            party: [...runtime.party, role],
          },
        });
      },
      leaveTeam: (characterId) => {
        set((s) => {
          if (!s.runtime) return s;
          // Keep the member's progress so that joinTeam can restore it.
          const leaving = s.runtime.party.find((p) => p.characterId === characterId);
          if (!leaving) return s;
          return {
            runtime: {
              ...s.runtime,
              allRoles: { ...s.runtime.allRoles, [characterId]: { ...leaving } },
              party: s.runtime.party.filter((p) => p.characterId !== characterId),
            },
          };
        });
      },
      isInTeam: (characterId) => {
        return Boolean(get().runtime?.party.some((p) => p.characterId === characterId));
      },
      modifyStat: (target, stat, delta) => {
        set((s) => {
          if (!s.runtime) return s;
          const party = s.runtime.party.map((role, idx) => {
            const match = target === 'protagonist' ? idx === 0 : role.characterId === target;
            if (!match) return role;
            const copy = { ...role } as Record<string, unknown>;
            if (typeof copy[stat] === 'number') {
              copy[stat] = Math.max(0, (copy[stat] as number) + delta);
            }
            return copy as unknown as RoleInstance;
          });
          return { runtime: { ...s.runtime, party } };
        });
      },
      setFlag: (key, value) => {
        set((s) =>
          s.runtime
            ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [key]: value } } }
            : s
        );
      },
      getFlag: (key) => get().runtime?.flags[key],
      rest: async () => {
        const { activeMod, runtime, modExtensionRuntime } = get();
        if (!runtime) return;
        audioEngine.playSfx('heal');
        set({
          runtime: {
            ...runtime,
            party: restParty(runtime.party, activeMod, 'rest', modExtensionRuntime),
          },
        });
      },
      openShop: async (shopId) => {
        ensureInputBlocked();
        await new Promise<void>((resolve) => {
          set({ activeShopId: shopId, shopResolve: resolve });
        });
        set({ activeShopId: null, shopResolve: null });
      },
      teleport: async (sceneId, x, y, z, rotY = 0) => {
        ensureInputBlocked();
        let targetId = sceneId;
        const tpHooks = get().modExtensionRuntime;
        if (tpHooks?.hasHook('game.onBeforeTeleport')) {
          const fromId = get().runtime?.sceneId ?? '';
          const res = tpHooks.invokeHookSync(
            'game.onBeforeTeleport',
            {
              fromSceneId: fromId,
              toSceneId: sceneId,
              source: 'story',
              fromIsWorldMap: Boolean(get().activeMod.scenes.find((s) => s.id === fromId)?.isWorldMap),
              force: true,
              isDebug: false,
            },
            () => ({ allow: true, targetSceneId: sceneId })
          ) as { allow?: boolean; reason?: string; targetSceneId?: string } | null;
          if (res && res.allow === false) {
            if (res.reason) get().pushToast(res.reason, 'warn');
            return;
          }
          if (res?.targetSceneId) targetId = String(res.targetSceneId);
        }
        const nextScene = get().activeMod.scenes.find((s) => s.id === targetId);
        if (!nextScene) return;
        // A redirect drops the story's coordinates (they belong to the original scene).
        const pos = targetId === sceneId ? { x, y, z, rotY } : { ...nextScene.spawnPoint };
        audioEngine.playBgm(nextScene.bgmId);
        set((s) =>
          s.runtime
            ? {
                runtime: {
                  ...s.runtime,
                  sceneId: targetId,
                  playerPos: pos,
                },
                ...(s.runtime.sceneId === targetId
                  ? { playerWarp: { seq: (s.playerWarp?.seq ?? 0) + 1, sceneId: targetId, pos: { ...pos } } }
                  : { playerWarp: null }),
              }
            : s
        );
      },
      setEntityVisible: (entityId, visible) => {
        set((s) => {
          if (!s.runtime) return s;
          const setHidden = new Set(s.runtime.hiddenEntities);
          if (visible) {
            setHidden.delete(entityId);
            setHidden.add(`show:${entityId}`);
          } else {
            setHidden.add(entityId);
            setHidden.delete(`show:${entityId}`);
          }
          return { runtime: { ...s.runtime, hiddenEntities: Array.from(setHidden) } };
        });
      },
      runNpcBehavior: (cmd) => {
        set((s) => ({
          cutsceneQueue: [
            ...s.cutsceneQueue,
            {
              id: nextCutsceneCmdId++,
              type: 'npc_behavior',
              npcId: cmd.npcId,
              npcAction: cmd.action,
              npcPos: cmd.position,
              npcRotY: cmd.rotY,
              speed: cmd.speed,
              npcMoveAnim: cmd.moveAnimation,
              npcArriveAnim: cmd.arriveAnimation,
            },
          ],
        }));
      },
      playAudio: (kind, id) => {
        if (kind === 'bgm') audioEngine.playBgm(id);
        else audioEngine.playSfx(id);
      },
      endGame: async (title, summary, endingKind) => {
        ensureInputBlocked();
        audioEngine.playSfx(endingKind === 'bad' ? 'defeat' : 'victory');
        await new Promise<void>((resolve) => {
          set({ ending: { title, summary, endingKind, resolve } });
        });
        set({ ending: null });
      },
    }, epoch);

    try {
      await runEventGraph(graph, bridge);
    } catch (err) {
      if (!(err instanceof StaleStorySessionError)) throw err;
    } finally {
      appendEventTraceLog(set, get, 'end', graphTrace);
      set((s) => ({
        isEventRunning: false,
        isEventBlockingInput: false,
        activeEventStack: s.activeEventStack.filter((e) => e !== graphTrace),
      }));
    }
  },

  useOrEquipInventoryItem: (itemId, roleIndex, confirmed = {}) => {
    const { activeMod, runtime, pushToast, modExtensionRuntime: hooks } = get();
    if (!runtime) return;
    const item = activeMod.items.find((i) => i.id === itemId);
    const member = runtime.party[roleIndex];
    if (!item || !member) return;
    const eunuchSex = sexIdOfKind('eunuch');
    const castrating = Boolean(
      confirmed.castration && item.needCastration && sexKind(member.sex) === 'male' && eunuchSex !== undefined
    );
    // Checked and applied as one step: the change is only committed if the item is really used.
    const role: RoleInstance = castrating ? { ...member, sex: eunuchSex! } : member;

    const ownerBound = item.type === 'weapon' || item.type === 'armor' || item.type === 'manual';
    const currentOwnerId = runtime.itemOwners[itemId];
    if (
      !confirmed.ownerTransfer &&
      ownerBound &&
      currentOwnerId &&
      currentOwnerId !== role.characterId
    ) {
      const ownerInParty = runtime.party.find((p) => p.characterId === currentOwnerId);
      const ownerDef = activeMod.characters.find((c) => c.id === currentOwnerId);
      const currentOwnerName = ownerInParty?.name ?? ownerDef?.name ?? tr('角色{currentOwnerId}', { currentOwnerId });
      set({
        pendingOwnerTransfer: {
          itemId,
          roleIndex,
          currentOwnerName,
        },
      });
      return;
    }

    if (item.needCastration && sexKind(role.sex) === 'male') {
      const elig = canUseItem(role, item, hooks);
      if (elig.ok && elig.needsCastration) {
        set({ pendingCastration: { itemId, roleIndex } });
        return;
      }
    }

    const res = useItemOnRole(role, item, activeMod, hooks);
    if (!res.ok) {
      pushToast(res.message, 'warn');
      return;
    }
    if (castrating) {
      audioEngine.playClip('nancanjiao.wav');
      set({ screenRedFlash: true });
      setTimeout(() => set({ screenRedFlash: false }), 2000);
      pushToast(tr('{val} 挥剑自宫，习得绝世奇功！', { val: role.name ? tMod(role.name) : tr('主角') }), 'warn');
    }

    let nextInv = runtime.inventory;
    if (res.consumed) {
      nextInv = removeInventoryItem(runtime.inventory, itemId, 1).inventory;
    }

    const nextOwners = { ...runtime.itemOwners };
    let nextParty = runtime.party;

    // Clear previous owner's slot if transferring an owned weapon/armor/manual
    if (ownerBound && currentOwnerId && currentOwnerId !== role.characterId) {
      const prevOwner = nextParty.find((m) => m.characterId === currentOwnerId);
      if (prevOwner) {
        const prevSlot =
          item.type === 'weapon' && prevOwner.weaponId === itemId
            ? 'weapon'
            : item.type === 'armor' && prevOwner.armorId === itemId
              ? 'armor'
              : item.type === 'manual' && prevOwner.xiulianItemId === itemId
                ? 'manual'
                : undefined;
        if (prevSlot) {
          hooks?.emitHookSync('rpg.onUnequipItem', { role: prevOwner, item, slot: prevSlot });
        }
      }
      nextParty = nextParty.map((m) => {
        if (m.characterId !== currentOwnerId) return m;
        return {
          ...m,
          weaponId: item.type === 'weapon' && m.weaponId === itemId ? undefined : m.weaponId,
          armorId: item.type === 'armor' && m.armorId === itemId ? undefined : m.armorId,
          xiulianItemId:
            item.type === 'manual' && m.xiulianItemId === itemId ? undefined : m.xiulianItemId,
        };
      });
    }

    // Owners follow the role's slots: an item unequipped or replaced here no longer has this holder.
    for (const slot of ['weaponId', 'armorId', 'xiulianItemId'] as const) {
      const prevId = role[slot];
      if (prevId && prevId !== res.role[slot] && nextOwners[prevId] === role.characterId) {
        delete nextOwners[prevId];
      }
    }
    if (ownerBound) {
      const holds = [res.role.weaponId, res.role.armorId, res.role.xiulianItemId].includes(itemId);
      if (holds) nextOwners[itemId] = role.characterId;
      else if (nextOwners[itemId] === role.characterId) delete nextOwners[itemId];
    }

    nextParty = nextParty.map((r, idx) => (idx === roleIndex ? res.role : r));
    const nextAll = { ...runtime.allRoles };
    for (const p of nextParty) {
      nextAll[p.characterId] = { ...p };
    }
    audioEngine.playSfx(item.type === 'consumable' ? 'heal' : 'click');
    set({
      runtime: {
        ...runtime,
        party: nextParty,
        allRoles: nextAll,
        inventory: nextInv,
        itemOwners: nextOwners,
      },
    });
    pushToast(res.message, 'success');
    if (res.afterScript) {
      const scriptRef = res.afterScript.trim();
      if (scriptRef.startsWith('api:')) {
        void get().invokeCustomLuaApi(scriptRef.slice(4), [role.characterId, itemId]);
      } else if (scriptRef) {
        void get().runEventById(
          scriptRef.startsWith('lua:') ? scriptRef : `lua:${scriptRef}`,
          { useItemId: itemId }
        );
      }
    }
  },

  healPartyMemberOutOfBattle: (healerIdx, targetIdx) => {
    const { runtime, activeMod, pushToast } = get();
    if (!runtime) return;
    const healer = runtime.party[healerIdx];
    const target = runtime.party[targetIdx];
    if (!healer || !target) return;
    const res = healAllyOutOfBattle(healer, target, activeMod, get().modExtensionRuntime);
    if (!res.ok) {
      pushToast(res.message, 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const nextParty = runtime.party.map((r, idx) => supportResultFor(idx, healerIdx, targetIdx, res) ?? r);
    set({ runtime: { ...runtime, party: nextParty } });
    pushToast(res.message, 'success');
  },

  depoisonPartyMemberOutOfBattle: (healerIdx, targetIdx) => {
    const { runtime, pushToast } = get();
    if (!runtime) return;
    const healer = runtime.party[healerIdx];
    const target = runtime.party[targetIdx];
    if (!healer || !target) return;
    const res = depoisonAllyOutOfBattle(healer, target, get().modExtensionRuntime, get().activeMod);
    if (!res.ok) {
      pushToast(res.message, 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const nextParty = runtime.party.map((r, idx) => supportResultFor(idx, healerIdx, targetIdx, res) ?? r);
    set({ runtime: { ...runtime, party: nextParty } });
    pushToast(res.message, 'success');
  },

  getLeavePartyGate: (roleIdx) => {
    const { runtime, activeMod, modExtensionRuntime: hooks, battle } = get();
    const member = runtime?.party[roleIdx];
    if (!runtime || !member) return { allow: false, hidden: true };
    const isProtagonist = roleIdx <= 0 || member.characterId === activeMod.protagonistId;
    const fallback = isProtagonist
      ? { allow: false, reason: tr('主角不能离开队伍') }
      : { allow: true };
    if (!hooks?.hasHook('rpg.canLeaveParty')) return fallback;
    const scene = activeMod.scenes.find((s) => s.id === runtime.sceneId);
    const out = hooks.invokeHookSync(
      'rpg.canLeaveParty',
      {
        role: member,
        roleIndex: roleIdx,
        inBattle: Boolean(battle && battle.status === 'ongoing'),
        sceneId: runtime.sceneId,
        isWorldMap: Boolean(scene?.isWorldMap),
      },
      () => fallback
    ) as { allow?: unknown; hidden?: unknown; reason?: unknown; runApi?: unknown } | null | undefined;
    if (!out || typeof out !== 'object') return fallback;
    return {
      // The protagonist (party slot 0) can never be removed by the engine itself.
      allow: out.allow !== false && (roleIdx > 0 || typeof out.runApi === 'string'),
      ...(out.hidden === true ? { hidden: true } : {}),
      ...(typeof out.reason === 'string' && out.reason ? { reason: out.reason } : {}),
      ...(typeof out.runApi === 'string' && out.runApi ? { runApi: out.runApi } : {}),
    };
  },

  leavePartyMember: async (roleIdx) => {
    const { runtime, activeMod, pushToast } = get();
    if (!runtime) return;
    const member = runtime.party[roleIdx];
    if (!member) return;
    const gate = get().getLeavePartyGate(roleIdx);
    if (!gate.allow) {
      if (gate.reason) pushToast(gate.reason, 'warn');
      return;
    }
    if (gate.runApi) {
      await get().invokeCustomLuaApi(gate.runApi, [member.characterId]);
      return;
    }
    if (roleIdx <= 0) return;
    const def = activeMod.characters.find((c) => c.id === member.characterId);
    const scripts = activeMod.scripts ?? {};
    if (
      def?.leaveEventId &&
      (scripts[`events/${def.leaveEventId}`] || scripts[def.leaveEventId])
    ) {
      await get().runEventById(`lua:${def.leaveEventId}`);
      return;
    }
    const out = unequipForLeave(member, runtime.itemOwners);
    emitUnequipForLeave(member, activeMod, get().modExtensionRuntime);
    set({
      runtime: {
        ...runtime,
        allRoles: { ...runtime.allRoles, [member.characterId]: out.role },
        itemOwners: out.owners,
        party: runtime.party.filter((_, idx) => idx !== roleIdx),
      },
    });
    pushToast(tr('{name} 已离队', { name: tMod(member.name) }), 'info');
  },

  buyShopItem: (shopId, itemId, qty = 1, entryOverride) => {
    const { activeMod, runtime, pushToast } = get();
    if (!runtime) return;
    const shop = activeMod.shops.find((s) => s.id === shopId);
    const entry =
      entryOverride && Number.isFinite(Number(entryOverride.price))
        ? {
            itemId,
            price: Math.max(0, Number(entryOverride.price)),
            stock: Number.isFinite(Number(entryOverride.stock)) ? Number(entryOverride.stock) : -1,
          }
        : shop?.items.find((i) => i.itemId === itemId);
    const item = activeMod.items.find((i) => i.id === itemId);
    if (!entry || !item || qty <= 0) return;

    const stockKey = `${shopId}:${itemId}`;
    const boughtSoFar = runtime.shopBoughtCounts[stockKey] ?? 0;
    const remainingStock = entry.stock >= 0 ? Math.max(0, entry.stock - boughtSoFar) : Infinity;
    const actualQty = Number.isFinite(remainingStock) ? Math.min(qty, remainingStock) : qty;
    if (actualQty <= 0) {
      pushToast(tr('【{name}】已售罄！', { name: tMod(item.name) }), 'warn');
      return;
    }

    const totalCost = entry.price * actualQty;
    if (runtime.silver < totalCost) {
      pushToast(tr('银两不足！'), 'warn');
      return;
    }
    audioEngine.playSfx('chest');
    set({
      runtime: {
        ...runtime,
        silver: runtime.silver - totalCost,
        inventory: addInventoryItem(runtime.inventory, itemId, actualQty),
        shopBoughtCounts: {
          ...runtime.shopBoughtCounts,
          [stockKey]: boughtSoFar + actualQty,
        },
      },
    });
    pushToast(
      tr('购入【{name}】 × {actualQty}（-{totalCost}两）', { name: tMod(item.name), actualQty, totalCost }),
      'success'
    );
  },

  closeShop: () => {
    const resolver = get().shopResolve;
    set({ activeShopId: null, shopResolve: null });
    resolver?.();
  },

  openShopById: async (shopId) => {
    const { runtime, activeMod, modExtensionRuntime: hooks, pushToast } = get();
    const id = String(shopId ?? '');
    if (!runtime || !id) return;
    // A virtual shop id only works when a MOD hook can stock it.
    if (!activeMod.shops.some((s) => s.id === id) && !hooks?.hasHook('ui.getShopConfig')) {
      pushToast(tr('未找到商店：{id}', { id }), 'warn');
      return;
    }
    if (get().shopResolve) get().closeShop();
    await new Promise<void>((resolve) => {
      set({ activeShopId: id, shopResolve: resolve });
    });
  },

  openBag: (opts) => {
    if (!get().runtime) return;
    const prev = get().bagRequest?.seq ?? 0;
    set({ bagRequest: { ...(opts ?? {}), seq: prev + 1 } });
  },

  useItemFromBag: (itemId) => {
    const { activeMod, runtime, pushToast, modExtensionRuntime: hooks } = get();
    if (!runtime) return;
    const item = activeMod.items.find((i) => i.id === itemId);
    const count = runtime.inventory.find((e) => e.itemId === itemId)?.count ?? 0;
    if (!item || count <= 0) return;
    type NoTargetResult = { ok?: unknown; consumed?: unknown; message?: unknown; afterScript?: unknown };
    const fallback = (): NoTargetResult =>
      item.useScript
        ? { ok: true, consumed: false, afterScript: item.useScript }
        : { ok: false, message: tr('此道具不能在此使用') };
    const out = (
      hooks?.hasHook('rpg.onUseItemNoTarget')
        ? hooks.invokeHookSync('rpg.onUseItemNoTarget', { item, count, inBattle: false }, () => fallback())
        : fallback()
    ) as NoTargetResult | null | undefined;
    const res = out && typeof out === 'object' ? out : fallback();
    const message = typeof res.message === 'string' ? res.message : '';
    if (res.ok === false) {
      if (message) pushToast(message, 'warn');
      return;
    }
    if (res.consumed === true) {
      const cur = get().runtime;
      if (cur) {
        set({ runtime: { ...cur, inventory: removeInventoryItem(cur.inventory, itemId, 1).inventory } });
      }
    }
    if (message) pushToast(message, 'success');
    const scriptRef =
      typeof res.afterScript === 'number' || typeof res.afterScript === 'string'
        ? String(res.afterScript).trim()
        : '';
    if (!scriptRef) return;
    if (scriptRef.startsWith('api:')) {
      void get().invokeCustomLuaApi(scriptRef.slice(4), [itemId]);
    } else {
      void get().runEventById(
        scriptRef.startsWith('lua:') || scriptRef.startsWith('events/') ? scriptRef : `lua:${scriptRef}`,
        { useItemId: itemId }
      );
    }
  },

  checkCanSave: (slotId) => {
    const { runtime, activeMod, modExtensionRuntime: hooks, battle, isEventRunning } = get();
    if (!runtime) return { allow: false };
    const scene = activeMod.scenes.find((s) => s.id === runtime.sceneId);
    const ctx = {
      slotId,
      sceneId: runtime.sceneId,
      isWorldMap: Boolean(scene?.isWorldMap),
      inBattle: Boolean(battle && battle.status === 'ongoing'),
      isEventRunning,
      isAuto: slotId === 'autosave',
    };
    const fallback = (c: typeof ctx): { allow: boolean; reason?: string } =>
      activeMod.jyx2Meta?.saveWorldMapOnly && !c.isAuto && !c.isWorldMap
        ? { allow: false, reason: tr('只能在大地图存档') }
        : { allow: true };
    if (!hooks?.hasHook('game.canSave')) return fallback(ctx);
    return normalizeGate(hooks.invokeHookSync('game.canSave', ctx, fallback), fallback(ctx));
  },

  checkCanLoad: (slotId) => {
    const { runtime, modExtensionRuntime: hooks, battle, isEventRunning } = get();
    // Loading from the title screen (no game running) is never vetoed.
    if (!runtime || !hooks?.hasHook('game.canLoad')) return { allow: true };
    const ctx = {
      slotId,
      sceneId: runtime.sceneId,
      inBattle: Boolean(battle && battle.status === 'ongoing'),
      isEventRunning,
    };
    return normalizeGate(hooks.invokeHookSync('game.canLoad', ctx, () => ({ allow: true })), { allow: true });
  },

  syncCreateTeamDebugSave: async (opts) => {
    const { activeMod, activeModOrigin, pushToast } = get();
    const modId = activeMod.meta.id;
    const binding = activeModOrigin?.binding;
    const projectPath = binding?.backend === 'disk-path' ? binding.projectPath : undefined;
    const workspaceDir = activeModOrigin?.sourceKind === 'local-dir' ? activeModOrigin.sourceId : undefined;
    const found = await readCreateTeamDebugFile(modId, { projectPath, workspaceDir });
    if (!found) {
      if (get().tempDebugSave?.modId === modId) {
        set({ tempDebugSave: null, tempDebugSource: null });
      }
      return null;
    }
    const built = buildDebugSaveFromConfig(activeMod, found.text, { sourcePath: found.sourcePath });
    if (!built.hasEntries || !built.save) {
      if (get().tempDebugSave?.modId === modId) {
        set({ tempDebugSave: null, tempDebugSource: null });
      }
      return null;
    }
    set({ tempDebugSave: built.save, tempDebugSource: found.sourcePath });
    const notifyKey = `${modId}::${found.sourcePath}::${found.text}`;
    if (opts?.forceToast || lastNotifiedDebugConfigKey !== notifyKey) {
      lastNotifiedDebugConfigKey = notifyKey;
      pushToast(tr('已读取 CreateTeamDebug.txt，生成临时调试存档'), 'success');
      if (built.warnings.length > 0) {
        pushToast(tr('调试配置解析提示：{warn}', { warn: built.warnings.slice(0, 2).join('；') }), 'warn');
      }
    }
    return built.save;
  },

  applyCreateTeamDebugText: (text, sourcePath) => {
    const { activeMod, pushToast } = get();
    const built = buildDebugSaveFromConfig(activeMod, text, { sourcePath });
    if (!built.hasEntries || !built.save) {
      pushToast(tr('未在调试配置中解析到有效条目'), 'warn');
      return { ok: false, warnings: built.warnings, save: null };
    }
    saveWebCreateTeamDebugText(activeMod.meta.id, text);
    lastNotifiedDebugConfigKey = `${activeMod.meta.id}::${sourcePath ?? 'manual'}::${text}`;
    set({ tempDebugSave: built.save, tempDebugSource: sourcePath ?? 'manual' });
    pushToast(tr('已读取 CreateTeamDebug.txt，生成临时调试存档'), 'success');
    if (built.warnings.length > 0) {
      pushToast(tr('调试配置解析提示：{warn}', { warn: built.warnings.slice(0, 2).join('；') }), 'warn');
    }
    return { ok: true, warnings: built.warnings, save: built.save };
  },

  clearTempDebugSave: () => {
    const modId = get().activeMod.meta.id;
    saveWebCreateTeamDebugText(modId, null);
    lastNotifiedDebugConfigKey = null;
    set({ tempDebugSave: null, tempDebugSource: null });
  },

  saveToSlot: async (requestedSlotId, requestedLabel) => {
    const { activeMod, runtime, pushToast, modExtensionRuntime: hooks } = get();
    if (!runtime) return;
    const gate = get().checkCanSave(requestedSlotId);
    if (!gate.allow) {
      // Autosaves are skipped quietly; a manual save tells the player why.
      if (requestedSlotId !== AUTOSAVE_SLOT_ID) pushToast(gate.reason || tr('当前无法存档'), 'warn');
      return;
    }
    // `saveSlots.autosave: 'shared'` redirects autosaves into the first manual slot; there they get
    // the normal summary label instead of "自动存档".
    const slotId =
      requestedSlotId === AUTOSAVE_SLOT_ID ? resolveAutosaveSlotId(activeMod.saveSlots) : requestedSlotId;
    const label = slotId === requestedSlotId ? requestedLabel : undefined;
    const scene = get().getCurrentScene();
    const lv = runtime.party[0]?.level ?? 1;
    // Stored in canonical (zh-CN) form; SaveSheet localizes it at display time via tMod,
    // so the label follows later language switches.
    const defaultLabel = `${lv}级 · ${scene?.name ?? '江湖'} · 队伍:${runtime.party.length}人`;
    const resolvedLabel =
      label ||
      (hooks?.hasHook('game.formatSaveSummary')
        ? String(
            hooks.invokeHookSync(
              'game.formatSaveSummary',
              {
                save: {
                  slotId,
                  sceneId: runtime.sceneId,
                  sceneName: scene?.name ?? runtime.sceneId,
                  silver: runtime.silver,
                  party: runtime.party,
                  flags: runtime.flags,
                  modData: runtime.modData,
                },
                defaultSummary: defaultLabel,
                slotId,
                summary: defaultLabel,
              },
              () => defaultLabel
            ) || defaultLabel
          )
        : defaultLabel);
    const save: GameSaveData = {
      version: '1.0.0',
      slotId,
      label: resolvedLabel,
      modId: activeMod.meta.id,
      modName: activeMod.meta.name,
      savedAt: new Date().toISOString(),
      playtimeSec: Math.round((Date.now() - runtime.startedAtMs) / 1000),
      sceneId: runtime.sceneId,
      sceneName: scene?.name ?? runtime.sceneId,
      playerPos: { ...runtime.playerPos },
      lastWorldPos: runtime.lastWorldPos ? { ...runtime.lastWorldPos } : undefined,
      silver: runtime.silver,
      party: runtime.party,
      allRoles: runtime.allRoles,
      inventory: runtime.inventory,
      flags: runtime.flags,
      openedChests: runtime.openedChests,
      openedChestIds: runtime.openedChestIds,
      triggeredOnce: runtime.triggeredOnce,
      hiddenEntities: runtime.hiddenEntities,
      eventOverrides: runtime.eventOverrides,
      eventCounters: runtime.eventCounters,
      eventPics: runtime.eventPics,
      fixObjectFlags: runtime.fixObjectFlags,
      sceneObjectStates: runtime.sceneObjectStates,
      sceneRoleAnimations: runtime.sceneRoleAnimations,
      shopBoughtCounts: runtime.shopBoughtCounts,
      itemOwners: runtime.itemOwners,
      leaveMusicOverride: runtime.leaveMusicOverride,
      worldBoat: runtime.worldBoat,
      startDateIso: runtime.startDateIso,
      questLog: runtime.questLog,
      modData: runtime.modData,
    };
    hooks?.emitHookSync('game.onSave', { slotId, label: save.label, save });
    const queueKey = `${save.modId}:${slotId}`;
    const prevWrite = saveSlotQueues.get(queueKey) ?? Promise.resolve();
    const runWrite = prevWrite
      .catch(() => {})
      .then(() => saveGameSlot(applySaveTransform(transformSaveForWrite, save)));
    saveSlotQueues.set(queueKey, runWrite);
    try {
      await runWrite;
    } finally {
      if (saveSlotQueues.get(queueKey) === runWrite) saveSlotQueues.delete(queueKey);
    }
    const saves = await listSaveSlots();
    set({ saves });
    pushToast(tr('已保存至【{label}】', { label: tMod(save.label) }), 'success');
  },

  importV1Saves: async (bundle) => {
    const mod = get().activeMod;
    const taken = filterSavesForMod(await listSaveSlots(), mod.meta.id).map((s) => s.slotId);
    const slots = pickImportSlots(mod, taken, bundle.archives.length);
    const failed: number[] = [];
    const saves = bundle.archives.flatMap((archive) => {
      const save = convertV1Archive(mod, archive, slots[0]);
      if (!save) {
        failed.push(archive.index);
        return [];
      }
      slots.shift();
      return [{ save, v1: archive }];
    });
    await hydrateModStorageFromDisk(mod.meta.id);
    const extRt = await ensureModExtensionRuntime(get, set, { onlyIfCoreScripts: true });
    const modData = Object.keys(bundle.files).length > 0 && Boolean(extRt?.hasHook('game.onImportV1'));
    extRt?.emitHookSync('game.onImportV1', { saves, files: bundle.files });
    await writeDiskModStorage(mod.meta.id, readModStorageObj(mod.meta.id));
    for (const { save } of saves) await saveGameSlot(applySaveTransform(transformSaveForWrite, save));
    const nextSaves = await listSaveSlots();
    set((s) => ({ saves: nextSaves, modStorageRev: s.modStorageRev + 1 }));
    return { imported: saves.length, failed, modData };
  },

  loadFromSave: (rawSave) => {
    const { activeMod, pushToast } = get();
    const loadGate = get().checkCanLoad(rawSave.slotId);
    if (!loadGate.allow) {
      pushToast(loadGate.reason || tr('当前无法读档'), 'warn');
      return;
    }
    if (activeMod.meta.id !== rawSave.modId) {
      pushToast(
        tr('存档已按 MOD 隔离：该存档属于【{modId}】，无法在【{name}】中载入', { modId: rawSave.modName ? tMod(rawSave.modName) : rawSave.modId, name: tMod(activeMod.meta.name) }),
        'warn'
      );
      return;
    }
    const save = claimStuckCompanionItems(migrateSaveSexes(applySaveTransform(transformSaveOnLoad, rawSave)));
    clearBattleTimers();
    endStorySession();
    clearPreBattleBgmState();
    audioEngine.stopPreview();
    activeBattleSessionId++;
    battlePromiseResolver = null;
    battleVisualReadyResolver = null;
    pendingVisualReadyBattleKey = null;
    const targetMod = activeMod;
    const scene = targetMod.scenes.find((s) => s.id === save.sceneId) ?? targetMod.scenes[0];
    applySceneEntryBgm(targetMod, scene);
    const repairedEvents = repairLegacyEventState(targetMod, save.eventOverrides, save.eventCounters);
    const repairedShops = repairRoamingShopKeepers(
      targetMod,
      save.sceneObjectStates,
      repairedEvents.eventOverrides,
      save.hiddenEntities
    );
    const repairedTriggeredOnce = pruneSlotTriggeredOnce(targetMod, save.triggeredOnce);
    set((prev) => ({
      appMode: 'playing',
      activeMod: cloneMod(targetMod),
      saveLoadSeq: prev.saveLoadSeq + 1,
      playerWarp: null,
      battle: null,
      activeBattleDef: null,
      battleResultSummary: null,
      battleLastSkillByUnit: {},
      battleLastSkillByRole: {},
      dialogue: null,
      activeShopId: null,
      activeCustomPanel: null,
      ending: null,
      gameOver: false,
      screenRedFlash: false,
      pendingBattleSelect: null,
      pendingOwnerTransfer: null,
      pendingCastration: null,
      isEventRunning: false,
      isEventBlockingInput: false,
      isTimelineActive: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
      runtime: {
        sceneId: scene.id,
        playerPos: { ...save.playerPos },
        lastWorldPos: save.lastWorldPos ? { ...save.lastWorldPos } : undefined,
        silver: save.silver,
        party: save.party,
        allRoles: save.allRoles ?? {},
        inventory: save.inventory,
        flags: save.flags,
        openedChests: save.openedChests,
        openedChestIds: save.openedChestIds ?? [],
        triggeredOnce: repairedTriggeredOnce,
        hiddenEntities: repairedShops.hiddenEntities,
        eventOverrides: repairedShops.eventOverrides,
        eventCounters: repairedEvents.eventCounters,
        eventPics: save.eventPics ?? {},
        fixObjectFlags: save.fixObjectFlags ?? {},
        sceneObjectStates: save.sceneObjectStates ?? {},
        sceneRoleAnimations: save.sceneRoleAnimations ?? {},
        shopBoughtCounts: save.shopBoughtCounts ?? {},
        // Only holders who still wear the item count (older saves kept holders of unequipped / departed roles).
        itemOwners: Object.fromEntries(
          Object.entries(save.itemOwners ?? {}).filter(([itemId, ownerId]) =>
            save.party.some(
              (p) => p.characterId === ownerId && [p.weaponId, p.armorId, p.xiulianItemId].includes(itemId)
            )
          )
        ),
        leaveMusicOverride: save.leaveMusicOverride ?? {},
        worldBoat: save.worldBoat,
        startDateIso: save.startDateIso ?? save.savedAt,
        questLog: save.questLog,
        startedAtMs: Date.now() - save.playtimeSec * 1000,
        modData: save.modData ?? {},
      },
    }));
    void ensureModExtensionRuntime(get, set, {
      force: true,
      onlyIfCoreScripts: true,
      onReady: (rt) => {
        rt.emitHookSync('game.onLoad', { save, runtime: get().runtime, slotId: save.slotId, sceneId: scene.id });
      },
    });
    pushToast(tr('已读取存档：{label}', { label: tMod(save.label) }), 'success');
  },

  // ===== BATTLE ACTIONS =====

  setBattleMode: (battleUi) => {
    const { battle, activeMod } = get();
    if (battle?.recorded) return;
    if (battleUi.mode === 'skill' && battleUi.selectedSkillId && battle) {
      const active = getActiveUnit(battle);
      const skillDef = activeMod.skills.find((s) => s.id === battleUi.selectedSkillId);
      if (active && skillDef) {
        set({
          battleUi,
          battleStanceCue: {
            unitId: active.unitId,
            skillId: skillDef.id,
            category: skillDef.category,
            weaponCode: skillDef.weaponCode,
            key: Date.now(),
          },
        });
        return;
      }
    }
    set({ battleUi });
  },

  notifyBattleVisualReady: (battleKey) => {
    pendingVisualReadyBattleKey = battleKey;
    const fn = battleVisualReadyResolver;
    if (fn) {
      fn(battleKey);
    }
  },

  toggleAutoBattle: () => {
    if (get().battle?.recorded) return;
    if (get().activeMod.jyx2Meta?.autoBattleOnly) {
      if (!get().autoBattle) {
        set({ autoBattle: true });
      }
      return;
    }
    const next = !get().autoBattle;
    set({ autoBattle: next });
    const battle = get().battle;
    if (!battle || battle.status !== 'ongoing') return;
    const active = getActiveUnit(battle);
    const turnKey = getBattleTurnKey(battle);
    if (!next) {
      // Player cancelled auto-battle: if a player unit's AI turn was merely scheduled (not yet executing)
      // and is not force-AI (e.g. fear/charm), cancel that timer immediately and hand control back to menu.
      if (active && !active.hasActed && !isUnitAIControlled(active, false)) {
        if (battleTurnPhase === 'ai_scheduled' || pendingAiSchedule?.turnKey === turnKey) {
          clearPendingAiSchedule();
          battleTurnPhase = 'manual';
          set({ battleUi: { mode: 'menu' } });
        } else if (battleTurnPhase === 'manual' && get().battleUi.mode === 'animating') {
          set({ battleUi: { mode: 'menu' } });
        }
      }
      return;
    }
    if (
      active &&
      active.team === 'player' &&
      !active.hasActed &&
      !isUnitAIControlled(active, false) &&
      (battleTurnPhase === 'manual' || battleTurnPhase === 'idle') &&
      get().battleUi.mode !== 'animating'
    ) {
      let curBattle = battle;
      if (active.hasMoved && active.turnStartPos) {
        const rev = revertMove(battle, active.unitId);
        if (rev.ok) {
          curBattle = rev.state;
          const revActive = getActiveUnit(curBattle);
          set({
            battle: curBattle,
            lastMovePath: null,
            battleSnapCue: revActive
              ? {
                  unitId: revActive.unitId,
                  coord: { col: revActive.col, row: revActive.row },
                  facingRotY: revActive.facingRotY,
                  key: Date.now(),
                }
              : null,
          });
        }
      }
      set({ battleUi: { mode: 'animating' } });
      scheduleAiTurn(
        get,
        set,
        curBattle.sessionId ?? activeBattleSessionId,
        Math.round(220 * battleSpeedFactor(get().battleSpeed))
      );
    }
  },

  toggleBattleSpeed: () => {
    const s = get();
    s.setBattleSpeed(
      nextBattleSpeed(s.battleSpeed, s.battleSpeedSteps ?? getModRules().battleSpeedSteps ?? DEFAULT_BATTLE_SPEED_STEPS)
    );
  },

  setBattleSpeed: (scale) => {
    if (get().battle?.recorded) return;
    const next = clampBattleSpeed(scale);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('jyx3_battle_speed', String(next));
    } catch {
      // Ignore storage restriction
    }
    set({ battleSpeed: next });
  },

  performBattleMove: (to) => {
    const { battle, activeMod, battleUi, battleSpeed, pushToast, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode !== 'move') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasMoved || active.hasActed) return;
    // Ignore clicking caster's own cell or occupied cells (1:1 BattleActionUIPanel.cs:180)
    if (to.col === active.col && to.row === active.row) return;
    const res = executeMove(battle, active.unitId, to, activeMod, hooks);
    if (!res.ok) {
      pushToast(res.reason ?? tr('无法移动'), 'warn');
      return;
    }
    audioEngine.playSfx('click');
    const sessionId = res.state.sessionId ?? activeBattleSessionId;
    const turnKey = getBattleTurnKey(res.state);
    const speedFactor = battleSpeedFactor(battleSpeed);
    const steps = Math.max(1, (res.path?.length ?? 2) - 1);
    const moveWaitMs = Math.max(180, Math.round(steps * 150 * speedFactor) + 80);

    battleTurnPhase = 'manual_moving';
    set({
      battle: res.state,
      battlePopupDelayMs: 0,
      lastMovePath: res.path
        ? { unitId: active.unitId, path: res.path, key: Date.now() }
        : null,
      battleUi: { mode: 'animating' },
    });

    scheduleBattleTimeout(sessionId, moveWaitMs, () => {
      const latest = get().battle;
      if (
        !latest ||
        (latest.sessionId ?? activeBattleSessionId) !== sessionId ||
        latest.status !== 'ongoing' ||
        getBattleTurnKey(latest) !== turnKey
      ) {
        return;
      }
      const curActive = getActiveUnit(latest);
      if (!curActive || curActive.hasActed) {
        schedulePostActionAdvance(get, set, Math.round(250 * battleSpeedFactor(get().battleSpeed)));
        return;
      }
      if (isUnitAIControlled(curActive, get().autoBattle)) {
        scheduleAiTurn(get, set, sessionId, Math.round(120 * battleSpeedFactor(get().battleSpeed)));
        return;
      }
      battleTurnPhase = 'manual';
      set({ battleUi: { mode: 'menu' } });
    });
  },

  performBattleUndoMove: () => {
    const { battle, battleUi } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode !== 'menu') return false;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || !active.hasMoved || !active.turnStartPos || active.hasActed) return false;
    const res = revertMove(battle, active.unitId);
    if (!res.ok) return false;
    audioEngine.playSfx('click');
    const updated = getActiveUnit(res.state);
    set({
      battle: res.state,
      lastMovePath: null,
      battleSnapCue: updated
        ? {
            unitId: updated.unitId,
            coord: { col: updated.col, row: updated.row },
            facingRotY: updated.facingRotY,
            key: Date.now(),
          }
        : null,
      battleUi: { mode: 'menu' },
    });
    return true;
  },

  performBattleSkill: (skillId, targetPos) => {
    const { battle, activeMod, battleUi, pushToast, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    const res = executeSkill(battle, active.unitId, skillId, targetPos, activeMod, Math.random, false, hooks);
    if (!res.ok) {
      pushToast(res.reason ?? tr('无法施招'), 'warn');
      return;
    }
    const skillDef = activeMod.skills.find((s) => s.id === (res.castVfx?.skillId ?? skillId));
    const { speedFactor, behitDelayMs, durationMs, skillNameDelayMs } = computeSkillTiming(
      skillDef,
      get().battleSpeed
    );
    playSkillAudio(skillDef, res.castVfx?.style ?? 'slash', speedFactor);
    const hadKill = (res.killedUnitIds?.length ?? 0) > 0;
    const sessionId = res.state.sessionId ?? activeBattleSessionId;

    battleTurnPhase = 'acting';
    set((s) => ({
      battle: res.state,
      battleUi: { mode: 'animating' },
      battleLastSkillByUnit: { ...s.battleLastSkillByUnit, [active.unitId]: skillId },
      battleLastSkillByRole: { ...s.battleLastSkillByRole, [active.role.characterId]: skillId },
      battlePopupDelayMs: behitDelayMs,
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            skillId: skillDef?.id,
            vfxConfig: skillDef?.vfxConfig,
            castVfx: skillDef?.castVfx,
            blockVfx: skillDef?.blockVfx,
            blockVfxAdd: skillDef?.blockVfxAdd,
            skillName: res.castVfx.skillName ?? skillDef?.name,
            category: skillDef?.category,
            weaponCode: skillDef?.weaponCode,
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            targetUnitIds: res.hitUnitIds,
            impactDelayMs: behitDelayMs,
            behitDelayMs,
            durationMs,
            skillNameDelayMs,
            isGhostShadowOn: skillDef?.isGhostShadowOn,
            ghostShadowColor: skillDef?.ghostShadowColor,
            key: Date.now(),
          }
        : null,
    }));

    const extraCast = res.extraCast;
    if (res.state.status === 'ongoing' && extraCast) {
      // Wait full duration of 1st strike before executing 2nd zuoyouhubo strike (1:1 BattleLoop.CastOnce)
      scheduleBattleTimeout(sessionId, durationMs, () => {
        const curB = get().battle;
        if (!curB || (curB.sessionId ?? activeBattleSessionId) !== sessionId || curB.status !== 'ongoing') {
          return;
        }
        const t2 = computeSkillTiming(skillDef, get().battleSpeed);
        const r2 = executeSkill(
          curB,
          active.unitId,
          extraCast.skillId,
          extraCast.targetPos,
          activeMod,
          Math.random,
          true,
          get().modExtensionRuntime
        );
        if (r2.ok) {
          playSkillAudio(skillDef, r2.castVfx?.style ?? 'slash', t2.speedFactor);
          set({
            battle: r2.state,
            battleUi: { mode: 'animating' },
            battlePopupDelayMs: t2.behitDelayMs,
            pendingVfx: r2.castVfx
              ? {
                  style: r2.castVfx.style,
                  skillId: skillDef?.id,
                  vfxConfig: skillDef?.vfxConfig,
                  castVfx: skillDef?.castVfx,
                  blockVfx: skillDef?.blockVfx,
                  blockVfxAdd: skillDef?.blockVfxAdd,
                  skillName: tr('{val}·左右互搏', { val: skillDef?.name ? tMod(skillDef.name) : tr('连击') }),
                  category: skillDef?.category,
                  weaponCode: skillDef?.weaponCode,
                  fromCell: r2.castVfx.from,
                  cells: r2.castVfx.cells,
                  attackerUnitId: active.unitId,
                  targetUnitIds: r2.hitUnitIds,
                  impactDelayMs: t2.behitDelayMs,
                  behitDelayMs: t2.behitDelayMs,
                  durationMs: t2.durationMs,
                  skillNameDelayMs: t2.skillNameDelayMs,
                  isGhostShadowOn: skillDef?.isGhostShadowOn,
                  ghostShadowColor: skillDef?.ghostShadowColor,
                  key: Date.now() + 1,
                }
              : null,
          });
          const killed2 = hadKill || (r2.killedUnitIds?.length ?? 0) > 0;
          finishActionAfterCast(get, set, sessionId, r2.state, killed2, t2.durationMs);
          return;
        }
        finishActionAfterCast(get, set, sessionId, curB, hadKill, 120);
      });
      return;
    }

    finishActionAfterCast(get, set, sessionId, res.state, hadKill, durationMs);
  },

  performBattleItem: (itemId, targetPos) => {
    const { battle, runtime, activeMod, battleUi, battleSpeed, pushToast, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing' || !runtime || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    const { result, inventory } = executeItemInBattle(
      battle,
      active.unitId,
      itemId,
      targetPos,
      runtime.inventory,
      activeMod,
      Math.random,
      hooks
    );
    if (!result.ok) {
      pushToast(result.reason ?? tr('无法使用物品'), 'warn');
      return;
    }
    const itemDef = activeMod.items.find((i) => i.id === itemId);
    const speedFactor = battleSpeedFactor(battleSpeed);
    const isAnqi = itemDef?.type === 'hidden_weapon';
    audioEngine.playSfx(isAnqi ? 'slash' : 'heal');
    const behitDelayMs = Math.round((isAnqi ? 420 : 120) * speedFactor);
    const durationMs = Math.round((isAnqi ? 1050 : 750) * speedFactor);
    const hadKill = (result.killedUnitIds?.length ?? 0) > 0;
    const sessionId = result.state.sessionId ?? activeBattleSessionId;

    battleTurnPhase = 'acting';
    set({
      battle: result.state,
      runtime: { ...runtime, inventory },
      battleUi: { mode: 'animating' },
      battlePopupDelayMs: behitDelayMs,
      ...(isAnqi
        ? {
            pendingVfx: {
              style: 'anqi',
              skillName: itemDef?.name,
              category: 'anqi',
              weaponCode: 0,
              fromCell: { col: active.col, row: active.row },
              cells: [targetPos],
              attackerUnitId: active.unitId,
              targetUnitIds: result.hitUnitIds,
              impactDelayMs: behitDelayMs,
              behitDelayMs,
              durationMs,
              key: Date.now(),
            },
          }
        : {
            battleStanceCue: {
              unitId: active.unitId,
              weaponCode: 0,
              key: Date.now(),
            },
            battleUnitClipCue: {
              unitId: active.unitId,
              clip: 'use_item',
              key: Date.now(),
            },
          }),
    });
    finishActionAfterCast(get, set, sessionId, result.state, hadKill, durationMs);
  },

  performBattleSelfItem: (itemId) => {
    const { battle, battleUi } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    get().performBattleItem(itemId, { col: active.col, row: active.row });
  },

  performBattleUsePoison: (targetPos) => {
    const { battle, activeMod, battleUi, battleSpeed, pushToast, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    const res = executeUsePoison(battle, active.unitId, targetPos, hooks, activeMod);
    if (!res.ok) {
      pushToast(res.reason ?? tr('无法用毒'), 'warn');
      return;
    }
    audioEngine.playSfx('poison');
    const speedFactor = battleSpeedFactor(battleSpeed);
    const behitDelayMs = Math.round(450 * speedFactor);
    const durationMs = Math.round(1050 * speedFactor);
    const sessionId = res.state.sessionId ?? activeBattleSessionId;
    battleTurnPhase = 'acting';
    set({
      battle: res.state,
      battleUi: { mode: 'animating' },
      battlePopupDelayMs: behitDelayMs,
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            ...supportActionSkillVfx(activeMod, 'use_poison'),
            skillName: res.castVfx.skillName ?? tr('施毒'),
            category: 'poison',
            weaponCode: 0,
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            targetUnitIds: res.hitUnitIds,
            impactDelayMs: behitDelayMs,
            behitDelayMs,
            durationMs,
            key: Date.now(),
          }
        : null,
    });
    finishActionAfterCast(get, set, sessionId, res.state, false, durationMs);
  },

  performBattleHeal: (targetPos) => {
    const { battle, activeMod, battleUi, battleSpeed, pushToast, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    const res = executeHealAction(battle, active.unitId, targetPos, activeMod, Math.random, hooks);
    if (!res.ok) {
      pushToast(res.reason ?? tr('无法医疗'), 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const speedFactor = battleSpeedFactor(battleSpeed);
    const behitDelayMs = Math.round(450 * speedFactor);
    const durationMs = Math.round(1050 * speedFactor);
    const sessionId = res.state.sessionId ?? activeBattleSessionId;
    battleTurnPhase = 'acting';
    set({
      battle: res.state,
      battleUi: { mode: 'animating' },
      battlePopupDelayMs: behitDelayMs,
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            ...supportActionSkillVfx(activeMod, 'heal'),
            skillName: res.castVfx.skillName ?? tr('医疗'),
            category: 'heal',
            weaponCode: 0,
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            impactDelayMs: behitDelayMs,
            behitDelayMs,
            durationMs,
            key: Date.now(),
          }
        : null,
    });
    finishActionAfterCast(get, set, sessionId, res.state, false, durationMs);
  },

  performBattleDepoison: (targetPos) => {
    const { battle, activeMod, battleUi, battleSpeed, pushToast, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    const res = executeDepoisonAction(battle, active.unitId, targetPos, Math.random, hooks, activeMod);
    if (!res.ok) {
      pushToast(res.reason ?? tr('无法解毒'), 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const speedFactor = battleSpeedFactor(battleSpeed);
    const behitDelayMs = Math.round(450 * speedFactor);
    const durationMs = Math.round(1050 * speedFactor);
    const sessionId = res.state.sessionId ?? activeBattleSessionId;
    battleTurnPhase = 'acting';
    set({
      battle: res.state,
      battleUi: { mode: 'animating' },
      battlePopupDelayMs: behitDelayMs,
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            ...supportActionSkillVfx(activeMod, 'depoison'),
            skillName: res.castVfx.skillName ?? tr('解毒'),
            category: 'heal',
            weaponCode: 0,
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            impactDelayMs: behitDelayMs,
            behitDelayMs,
            durationMs,
            key: Date.now(),
          }
        : null,
    });
    finishActionAfterCast(get, set, sessionId, res.state, false, durationMs);
  },

  performBattleWait: () => {
    const { battle, activeMod, battleUi } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    audioEngine.playSfx('click');
    const res = deferTurnWait(battle, active.unitId, activeMod, get().modExtensionRuntime);
    if (!res.deferred) return;
    const sessionId = res.state.sessionId ?? activeBattleSessionId;
    clearPendingAiSchedule();
    battleTurnPhase = 'advancing';
    set({
      battle: res.state,
      lastMovePath: null,
      battlePopupDelayMs: 0,
      battleUi: { mode: 'animating' },
    });
    beginActiveTurn(get, set, sessionId);
  },

  performBattleRest: () => {
    const { battle, activeMod, battleUi, battleSpeed, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing' || battleUi.mode === 'animating') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || active.hasActed) return;
    const res = executeRest(battle, active.unitId, activeMod, Math.random, hooks);
    if (res.ok) {
      audioEngine.playSfx('heal');
      const speedFactor = battleSpeedFactor(battleSpeed);
      const sessionId = res.state.sessionId ?? activeBattleSessionId;
      battleTurnPhase = 'acting';
      set({
        battle: res.state,
        battlePopupDelayMs: 0,
        battleUi: { mode: 'animating' },
      });
      finishActionAfterCast(get, set, sessionId, res.state, false, Math.round(500 * speedFactor));
    }
  },

  performBattleEndTurn: () => {
    if (get().battle?.recorded) return;
    const { battle, activeMod, modExtensionRuntime: hooks } = get();
    if (!battle || battle.status !== 'ongoing') return;
    const active = getActiveUnit(battle);
    if (!active || active.hasActed) return;
    const next = advanceTurn(battle, activeMod, hooks);
    const sessionId = next.sessionId ?? activeBattleSessionId;
    clearPendingAiSchedule();
    battleTurnPhase = 'advancing';
    set({
      battle: next,
      lastMovePath: null,
      battlePopupDelayMs: 0,
      battleUi: { mode: 'animating' },
    });
    beginActiveTurn(get, set, sessionId);
  },

  performBattleRetreat: () => {
    const { battle } = get();
    if (!battle || battle.status !== 'ongoing' || !battle.canRetreat) return;
    clearPendingAiSchedule();
    battleTurnPhase = 'idle';
    const next = retreatBattle(battle);
    set({ battle: next, battleUi: { mode: 'animating' } });
    checkBattleResolution(get, set, 120);
  },
}));

// The engine reads per-model overrides (borrowed motion rigs, re-skins) of whichever MOD is active.
setModelProfileSource(() => useGameStore.getState().activeMod?.modelProfiles);
setMaterialLibrarySource(() => useGameStore.getState().activeMod?.materials);
setCustomClipsSource(() => useGameStore.getState().activeMod?.customClips);
setCustomVfxSource(() => useGameStore.getState().activeMod?.customVfx);
setRegisteredWeaponOverlaySource(() => useGameStore.getState().activeMod?.weaponCatalog);
// Battle buff definitions (`data/buffs.json`) follow the active MOD.
setBuffDefSource(() => useGameStore.getState().activeMod?.buffs);
// Engine limits (skill level, team size, attribute caps) follow the active MOD's `rules`.
// A save may override them per difficulty / NG+ through `sdk.state.setRules`.
{
  let lastBase: ModRules | undefined;
  let lastPatch: unknown;
  let merged: ModRules | undefined;
  setModRulesSource(() => {
    const st = useGameStore.getState();
    const base = st.activeMod?.rules;
    const patch = st.runtime?.modData?.[SAVE_RULES_KEY];
    if (base !== lastBase || patch !== lastPatch) {
      lastBase = base;
      lastPatch = patch;
      merged = mergeModRules(base, patch as ModRules | undefined);
    }
    return merged;
  });
}

/**
 * JYX2 casts 医疗 / 解毒 / 用毒 as the built-in skills 95 / 94 / 93 (`SkillCastInstance.cs`), each with
 * its own motion (e.g. PingyizhiCure) and hit effect. Pass that skill so the renderer plays its sampled
 * motion instead of the generic `use_item` (potion) clip; MODs without these ids keep the old look.
 */
/**
 * The party slot after an out-of-battle heal / detox. When the healer treats themself, the result is
 * the treated role with the healer's stamina cost; otherwise each slot takes its own side.
 */
function supportResultFor(
  idx: number,
  healerIdx: number,
  targetIdx: number,
  res: { healer: RoleInstance; target: RoleInstance }
): RoleInstance | undefined {
  if (idx === healerIdx && idx === targetIdx) return { ...res.target, tili: res.healer.tili };
  if (idx === healerIdx) return res.healer;
  if (idx === targetIdx) return res.target;
  return undefined;
}

/**
 * A member leaving the party takes off what they wear and frees it for others (JYX2
 * `GameRuntimeData.LeaveTeam`: unequip all, clear ItemUser).
 */
function unequipForLeave(
  role: RoleInstance,
  owners: Record<string, string>
): { role: RoleInstance; owners: Record<string, string> } {
  const next = { ...owners };
  for (const id of [role.weaponId, role.armorId, role.xiulianItemId]) {
    if (id && next[id] === role.characterId) delete next[id];
  }
  return {
    role: {
      ...role,
      hp: Math.min(role.hp, role.maxHp),
      mp: Math.min(role.mp, role.maxMp),
      weaponId: undefined,
      armorId: undefined,
      xiulianItemId: undefined,
      expForItem: 0,
    },
    owners: next,
  };
}

function syncPartyToAllRoles(
  allRoles: Record<string, RoleInstance>,
  party: RoleInstance[]
): Record<string, RoleInstance> {
  if (party.length === 0) return allRoles;
  const next = { ...allRoles };
  for (const member of party) {
    next[member.characterId] = {
      ...member,
      skills: member.skills.map((s) => ({ ...s })),
    };
  }
  return next;
}

function cloneRecoveredNonPartyRole(
  role: RoleInstance,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): RoleInstance {
  const cloned: RoleInstance = {
    ...role,
    skills: role.skills.map((s) => ({ ...s })),
  };
  const eff = getEffectiveStats(cloned, buildItemMap(mod), hooks);
  cloned.hp = Math.max(1, eff.maxHp);
  cloned.mp = Math.max(0, eff.maxMp);
  cloned.tili = getRoleMaxTili(cloned, hooks);
  cloned.hurt = 0;
  cloned.poison = 0;
  return cloned;
}

function resolveLiveNpcItems(
  mod: ModPackage,
  runtime: GameRuntimeState,
  battleDef: BattleDef
): Record<string, InventoryEntry[]> {
  const result: Record<string, InventoryEntry[]> = {};
  const seen = new Set<string>();
  for (const slot of battleDef.enemies) {
    const cid = slot.characterId;
    if (seen.has(cid)) continue;
    seen.add(cid);
    const charDef = mod.characters.find((c) => c.id === cid);
    const joined = Boolean(runtime.flags[`joined_items_${cid}`]);
    const merged = new Map<string, number>();
    if (!joined && charDef?.items?.length) {
      for (const entry of charDef.items) {
        if (!entry || entry.count <= 0) continue;
        merged.set(entry.itemId, (merged.get(entry.itemId) ?? 0) + entry.count);
      }
    }
    const rawNpcItems = runtime.flags[`npc_items_${cid}`];
    if (typeof rawNpcItems === 'string' && rawNpcItems) {
      try {
        const parsed = JSON.parse(rawNpcItems);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (!entry || entry.itemId == null) continue;
            const count = Math.trunc(Number(entry.count) || 0);
            if (count <= 0) continue;
            const itemId = String(entry.itemId);
            merged.set(itemId, (merged.get(itemId) ?? 0) + count);
          }
        }
      } catch {
        // Ignore malformed legacy npc_items flag JSON
      }
    }
    if (joined || rawNpcItems) {
      result[cid] = Array.from(merged.entries()).map(([itemId, count]) => ({ itemId, count }));
    }
  }
  return result;
}

function emitUnequipForLeave(
  role: RoleInstance,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): void {
  if (!hooks?.hasHook('rpg.onUnequipItem')) return;
  const slots: Array<readonly ['weapon' | 'armor' | 'manual', string | undefined]> = [
    ['weapon', role.weaponId],
    ['armor', role.armorId],
    ['manual', role.xiulianItemId],
  ];
  for (const [slot, id] of slots) {
    if (!id) continue;
    const item = mod.items.find((i) => i.id === id);
    if (item) hooks.emitHookSync('rpg.onUnequipItem', { role, item, slot });
  }
}

/** A unit with new buff stacks; countdowns of buffs it no longer holds are dropped. */
function withUnitBuffs(u: BattleUnit, buffs: Record<string, number>): BattleUnit {
  const next: BattleUnit = { ...u, buffs: Object.keys(buffs).length > 0 ? buffs : undefined };
  if (next.buffTurns) pruneBuffTurns(next);
  return next;
}

const SUPPORT_ACTION_SKILL_IDS = { heal: '95', depoison: '94', use_poison: '93' } as const;

function supportActionSkillVfx(
  mod: ModPackage,
  action: keyof typeof SUPPORT_ACTION_SKILL_IDS
): Partial<PendingVfxPayload> {
  const skill = mod.skills.find((sk) => String(sk.id) === SUPPORT_ACTION_SKILL_IDS[action]);
  if (!skill) return {};
  return {
    skillId: skill.id,
    vfxConfig: skill.vfxConfig,
    castVfx: skill.castVfx,
    blockVfx: skill.blockVfx,
    blockVfxAdd: skill.blockVfxAdd,
  };
}

function playSkillAudio(
  skillDef: ModPackage['skills'][number] | undefined,
  style: string,
  speedFactor: number
): void {
  if (skillDef?.audio) {
    audioEngine.playClip(skillDef.audio, (skillDef.audioDelay ?? 0) * speedFactor);
  } else {
    audioEngine.playSfx(
      style === 'golden_heal'
        ? 'heal'
        : style === 'poison_mist'
          ? 'poison'
          : style === 'palm'
            ? 'palm'
            : 'slash'
    );
  }
  if (skillDef?.audio2) {
    audioEngine.playClip(skillDef.audio2, (skillDef.audioDelay2 ?? 0.2) * speedFactor);
  }
}

/** Maps a dynamic battle enemy spec's stat overrides onto a BattleDef enemy slot. */
function dynamicEnemyOverrides(e: DynamicBattleEnemySpec): Partial<BattleEnemySlot> {
  const role: Record<string, unknown> = { ...(e.role ?? {}) };
  if (typeof e.maxHp === 'number' && Number.isFinite(e.maxHp)) role.maxHp = e.maxHp;
  if (typeof e.maxMp === 'number' && Number.isFinite(e.maxMp)) role.maxMp = e.maxMp;
  if (Array.isArray(e.skills) && e.skills.length > 0) role.skills = e.skills;
  return {
    ...(Object.keys(role).length > 0 ? { role } : {}),
    ...(e.name ? { name: String(e.name) } : {}),
    ...(e.tags ? { tags: e.tags } : {}),
    ...(Array.isArray(e.items)
      ? {
          items: e.items
            .filter((it) => it && it.itemId != null && Number(it.count) >= 1)
            .map((it) => ({ itemId: String(it.itemId), count: Math.floor(Number(it.count)) })),
        }
      : {}),
  };
}

async function initBattleSession(
  battleDef: BattleDef,
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  playback?: BattlePlayback
): Promise<'victory' | 'defeat' | 'retreated'> {
  clearBattleTimers();
  const { activeMod, runtime } = get();
  if (!runtime) return 'defeat';
  if (debugQuickBattle && !playback) return 'victory';
  const epoch = storySessionEpoch;

  let selectedParty = runtime.party;
  const maxSize = Math.max(1, battleDef.maxPartySize ?? 6);
  const autoIds = (battleDef.autoTeamMates ?? []).map((id) => String(id));
  if (playback) {
    const parsed = parseBattlePlayback(playback, new Set(activeMod.characters.map((c) => c.id)));
    if (!parsed) return 'retreated';
    playback = parsed;
    for (const u of playback.initial.units) {
      const def = activeMod.characters.find(c => c.id === u.role.characterId)!;
      u.role.portraitId = def.portraitId;
      u.role.modelStyle = def.modelStyle;
    }
    selectedParty = playback.initial.units.filter((u) => u.team === 'player').map((u) => u.role);
  } else if (autoIds.length > 0) {
    const preHooks = get().modExtensionRuntime;
    const resolvedAuto = autoIds
      .map((id) => {
        const fromParty = runtime.party.find((r) => r.characterId === id);
        if (fromParty) return fromParty;
        const fromAll = runtime.allRoles[id];
        if (fromAll) return cloneRecoveredNonPartyRole(fromAll, activeMod, preHooks);
        const charDef = activeMod.characters.find((c) => c.id === id);
        return charDef ? createRoleInstance(charDef) : undefined;
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
    selectedParty = resolvedAuto.length > 0 ? resolvedAuto.slice(0, maxSize) : runtime.party.slice(0, maxSize);
  } else if (typeof window !== 'undefined' && runtime.party.length > 1) {
    const namedTeam = Boolean(battleDef.teamMates && battleDef.teamMates.length > 0);
    const leader = getPartyLeader(runtime.party, activeMod.protagonistId);
    let requiredIds = namedTeam
      ? battleDef.teamMates!.filter((id) => runtime.party.some((r) => r.characterId === id))
      : leader
        ? [leader.characterId]
        : [];
    const hasChoice = () =>
      runtime.party.some((r) => !requiredIds.includes(r.characterId)) && maxSize > requiredIds.length;
    const selectHooks = get().modExtensionRuntime;
    // Asked before deciding whether to show the screen: `leaderOptional` can make it necessary.
    const config =
      selectHooks?.hasHook('battle.getPartySelectConfig') && (hasChoice() || !namedTeam)
        ? (selectHooks.invokeHookSync(
            'battle.getPartySelectConfig',
            { battleId: battleDef.id, battleDef, party: runtime.party, requiredIds: [...requiredIds], maxPartySize: maxSize },
            () => ({})
          ) as BattlePartySelectConfig | null)
        : null;
    if (config && typeof config === 'object' && config.leaderOptional && !namedTeam) requiredIds = [];
    if (hasChoice()) {
      const pickedIds = await new Promise<string[] | null>((resolve) => {
        set({
          pendingBattleSelect: {
            battleDef,
            requiredIds,
            maxSize,
            ...(config && typeof config === 'object' ? { config } : {}),
            resolve,
          },
        });
      });
      if (!pickedIds) return 'retreated';
      const lockedIds = new Set(
        toLuaArray<{ characterId?: unknown }>(config?.locked).map((l) => String(l?.characterId))
      );
      const pickedSet = new Set([...requiredIds, ...pickedIds.filter((id) => !lockedIds.has(id))]);
      const pickOrder = [...pickedIds.map(String), ...requiredIds].filter((id) => pickedSet.has(id));
      selectedParty = runtime.party.filter((r) => pickedSet.has(r.characterId));
      // Default to preserving player selection order (matches V1 SelectRolePanel → spawn slots 1..6),
      // unless a MOD explicitly opts out with `keepSelectionOrder: false`.
      if (config?.keepSelectionOrder !== false) {
        selectedParty = reorderParty(selectedParty, pickOrder);
      }
      selectedParty = selectedParty.slice(0, maxSize);
      if (selectedParty.length === 0) selectedParty = leader ? [leader] : runtime.party.slice(0, 1);
      if (config?.reorderParty) {
        const rtNow = get().runtime;
        if (rtNow) set({ runtime: { ...rtNow, party: reorderParty(rtNow.party, pickOrder) } });
      }
    }
  }

  const battleLinkedScene = activeMod.scenes.find((s) => s.id === battleDef.sceneId);
  const effectiveBattleMetaUrl =
    battleDef.battleSceneMetaUrl ??
    (battleLinkedScene?.isBattleScene ? battleLinkedScene.sceneMetaUrl : undefined);
  const battleMeta = effectiveBattleMetaUrl
    ? await import('../engine/core/AssetCache')
        .then((m) => m.fetchSceneMeta(effectiveBattleMetaUrl))
        .catch(() => null)
    : null;
  if (epoch !== storySessionEpoch) return 'retreated';
  const hooks = get().modExtensionRuntime;
  let extraUnits: BattleExtraUnitSpec[] = [];
  if (!playback && hooks?.hasHook('battle.onPartySelected')) {
    const picked = hooks.invokeHookSync(
      'battle.onPartySelected',
      { battleId: battleDef.id, battleDef, selected: selectedParty, party: runtime.party },
      () => ({})
    ) as { selected?: unknown; extraUnits?: unknown } | null;
    if (picked && typeof picked === 'object') {
      if (picked.selected !== undefined) {
        const ids = toLuaArray<string>(picked.selected).map(String);
        const roles = ids
          .map(
            (id) =>
              selectedParty.find((r) => r.characterId === id) ??
              runtime.party.find((r) => r.characterId === id) ??
              (runtime.allRoles[id]
                ? cloneRecoveredNonPartyRole(runtime.allRoles[id], activeMod, hooks)
                : undefined)
          )
          .filter((r): r is NonNullable<typeof r> => Boolean(r));
        if (roles.length > 0) selectedParty = roles;
      }
      extraUnits = toLuaArray<BattleExtraUnitSpec>(picked.extraUnits);
    }
  }
  const previousSpeed = get().battleSpeed;
  const latestRuntime = get().runtime ?? runtime;
  const liveRoles = playback
    ? undefined
    : syncPartyToAllRoles(latestRuntime.allRoles, latestRuntime.party);
  const roleItems = playback
    ? undefined
    : resolveLiveNpcItems(activeMod, latestRuntime, battleDef);
  const bState = createBattleState(battleDef, selectedParty, activeMod, battleMeta, playback ? null : hooks, {
    extraUnits,
    allRoles: liveRoles,
    roleItems,
  });
  const playbackStart = playbackNow();
  if (playback) {
    bState.recorded = true;
    bState.canRetreat = false;
    bState.grid = playback.initial.grid;
    bState.units = playback.initial.units;
    bState.turnOrder = playback.initial.turnOrder;
    bState.status = 'ongoing';
  }
  const sessionId = bState.sessionId ?? ++activeBattleSessionId;
  activeBattleSessionId = sessionId;
  const battleSessionKey = `${bState.battleId}:${sessionId}`;
  pendingVisualReadyBattleKey = null;
  if (playback) {
    const previousAuto = get().autoBattle;
    interruptReplay = () => {
      if (get().battle?.sessionId !== sessionId) return;
      const finish = battlePromiseResolver;
      battlePromiseResolver = null;
      battleVisualReadyResolver?.(battleSessionKey);
      set({ battleSpeed: previousSpeed, autoBattle: previousAuto, battle: null, activeBattleDef: null,
        pendingVfx: null, lastMovePath: null, battlePopupDelayMs: 0, battleBanner: null });
      finish?.('retreated');
    };
  }
  capturePreBattleBgm();
  audioEngine.playBgm(battleDef.bgmId || '5');
  set({
    battle: bState,
    activeBattleDef: battleDef,
    battleUi: { mode: 'animating' },
    autoBattle: !!playback || Boolean(activeMod.jyx2Meta?.autoBattleOnly),
    battleSpeed: playback?.speed ? clampBattleSpeed(playback.speed)
      : (activeMod.jyx2Meta?.battleTimeScale ?? 1) >= 1.5 ? Math.max(2, previousSpeed) : previousSpeed,
    battleBanner: null,
    battleLastSkillByUnit: {},
    lastMovePath: null,
    pendingVfx: null,
    battlePopupDelayMs: 0,
    battleStanceCue: null,
    battleSnapCue: null,
    battleUnitClipCue: null,
    battleResultSummary: null,
  });

  const effectiveBattleGltfUrl =
    battleDef.battleSceneGltfUrl ??
    (battleLinkedScene?.isBattleScene ? battleLinkedScene.sceneGltfUrl : undefined);
  if (
    typeof window !== 'undefined' &&
    effectiveBattleGltfUrl &&
    pendingVisualReadyBattleKey !== battleSessionKey
  ) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (battleVisualReadyResolver === onReady) {
          battleVisualReadyResolver = null;
        }
        resolve();
      };
      const onReady = (key: string) => {
        if (key === battleSessionKey || key === bState.battleId) done();
      };
      battleVisualReadyResolver = onReady;
      const timer = setTimeout(done, 8000);
    });
  }

  if (get().battle?.sessionId !== sessionId) {
    return 'retreated';
  }
  set({ battleBanner: tr('战斗开始') });
  scheduleBattleTimeout(sessionId, 1450, () => {
    if (get().battle?.sessionId === sessionId) {
      set({ battleBanner: null });
    }
  });

  return new Promise<'victory' | 'defeat' | 'retreated'>((resolve) => {
    battlePromiseResolver = resolve;
    if (playback) {
      playRecordedBattle(get, set, sessionId, playback, previousSpeed, playbackStart);
      return;
    }
    if (bState.status !== 'ongoing') {
      checkBattleResolution(get, set, 120);
      return;
    }
    beginActiveTurn(get, set, sessionId);
  });
}

/** Reuse the standard battle stage, camera, VFX and hit popups. Only the recording changes
 * unit state. A replay must not execute AI or award EXP/inventory a second time. */
function playRecordedBattle(
  get: () => GameStoreState, set: (patch: Partial<GameStoreState>) => void,
  sessionId: number, playback: BattlePlayback, previousSpeed: number, started: number
): void {
  const { activeMod, battleSpeed } = get();
  const timed = playback.frames.map((frame) => {
    const skill = frame.cast && activeMod.skills.find((s) => s.id === frame.cast!.skillId);
    const timing = computeSkillTiming(skill, battleSpeed);
    const move = frame.path?.length ? Math.max(130, Math.round((frame.path.length - 1) * 150 * timing.speedFactor)) : 0;
    return { skill, timing, move, duration: frame.cast ? timing.durationMs : 180 };
  });
  const timeline = playbackTimeline(timed, playback.maxDurationMs);
  const epoch = started - Math.max(0, Math.min(600000, Number(playback.elapsedMs) || 0));
  let index = 0;
  // Target the original clock, not the previous callback's finish time. A slow GPU or an
  // OS suspend should never add dozens of stale animation waits to a resumed match.
  const at = (ms: number, fn: () => void) => scheduleBattleTimeout(sessionId, Math.max(0, epoch + ms - playbackNow()), fn);
  const step = () => {
    let { battle } = get();
    if (!battle || battle.sessionId !== sessionId) return;
    const elapsed = playbackNow() - epoch;
    while (index < timeline.length && elapsed >= timeline[index].end) {
      const past = playback.frames[index++];
      battle = applyPlaybackFrame(movePlaybackActor(battle, past), past);
    }
    if (index === timeline.length) {
      interruptReplay = null;
      clearBattleTimers();
      activeBattleSessionId++;
      const resolve = battlePromiseResolver;
      battlePromiseResolver = null;
      set({ battle: null, activeBattleDef: null, battleBanner: null, battleLastSkillByUnit: {}, lastMovePath: null,
        pendingVfx: null, battlePopupDelayMs: 0, autoBattle: false, battleSpeed: previousSpeed });
      resolve?.(playback.outcome);
      return;
    }
    const { skill, timing: baseTiming } = timed[index];
    const clock = timeline[index];
    const frame = playback.frames[index++];
    const moved = movePlaybackActor(battle, frame);
    const path = frame.path;
    const impact = () => {
      if (get().battle?.sessionId !== sessionId) return;
      const atImpact = playbackNow() - epoch;
      if (atImpact >= clock.end) {
        // Resume from a suspended tab without replaying an expired hit, sound or effect.
        set({ battle: applyPlaybackFrame(moved, frame), lastMovePath: null, pendingVfx: null });
        step();
        return;
      }
      const timing = scalePlaybackTiming(baseTiming, clock.scale, Math.max(0, atImpact - clock.cast));
      const cast = frame.cast;
      if (cast) playSkillAudio(skill, cast.style, timing.speedFactor);
      const next = applyPlaybackFrame(moved, frame);
      set({ battle: next, lastMovePath: null, battlePopupDelayMs: cast ? timing.behitDelayMs : 0,
        pendingVfx: cast ? {
          style: cast.style, skillId: skill?.id, vfxConfig: skill?.vfxConfig, castVfx: skill?.castVfx,
          blockVfx: skill?.blockVfx, blockVfxAdd: skill?.blockVfxAdd, skillName: skill?.name,
          category: skill?.category, weaponCode: skill?.weaponCode, fromCell: cast.from, cells: cast.cells,
          attackerUnitId: frame.actor, impactDelayMs: timing.behitDelayMs, behitDelayMs: timing.behitDelayMs,
          durationMs: timing.durationMs, skillNameDelayMs: timing.skillNameDelayMs,
          isGhostShadowOn: skill?.isGhostShadowOn, ghostShadowColor: skill?.ghostShadowColor, key: Date.now(),
        } : null });
      at(clock.end, step);
    };
    if (path?.length && elapsed < clock.cast) {
      set({ battle: moved, lastMovePath: { unitId: frame.actor, path, key: Date.now() },
        pendingVfx: null, battlePopupDelayMs: 0 });
      at(clock.cast, impact);
    } else impact();
  };
  at(timeline[0].start, step);
}

function beginActiveTurn(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  sessionId: number
): void {
  clearPendingAiSchedule();
  const battle = get().battle;
  if (!battle || (battle.sessionId ?? activeBattleSessionId) !== sessionId) return;
  if (battle.status !== 'ongoing') {
    battleTurnPhase = 'idle';
    checkBattleResolution(get, set, 120);
    return;
  }
  const speedFactor = battleSpeedFactor(get().battleSpeed);
  const active = getActiveUnit(battle);
  if (!active) {
    schedulePostActionAdvance(get, set, Math.round(350 * speedFactor));
    return;
  }

  const ph = applyStartOfTurnPoisonHurt(battle, get().modExtensionRuntime, get().activeMod);
  const proceed = () => {
    const latest = get().battle;
    if (!latest || (latest.sessionId ?? activeBattleSessionId) !== sessionId) return;
    if (latest.status !== 'ongoing') {
      battleTurnPhase = 'idle';
      checkBattleResolution(get, set, 120);
      return;
    }
    if (ph.skipTurn) {
      schedulePostActionAdvance(get, set, Math.round(350 * speedFactor));
      return;
    }
    const curActive = getActiveUnit(latest);
    if (!curActive) {
      // A `battle.onTurnStart` hook killed the unit: pass the turn on instead of stalling.
      schedulePostActionAdvance(get, set, Math.round(350 * speedFactor));
      return;
    }
    if (isUnitAIControlled(curActive, get().autoBattle)) {
      set({ battleUi: { mode: 'animating' } });
      scheduleAiTurn(
        get,
        set,
        sessionId,
        Math.round(220 * battleSpeedFactor(get().battleSpeed))
      );
    } else {
      battleTurnPhase = 'manual';
      set({ battleUi: { mode: 'menu' } });
    }
  };

  if (ph.triggered || ph.skipTurn) {
    battleTurnPhase = 'turn_start_delay';
    set({ battle: ph.state, battleUi: { mode: 'animating' }, battlePopupDelayMs: 0 });
    scheduleBattleTimeout(sessionId, Math.round(300 * speedFactor), proceed);
  } else {
    // A hook may change units without any popup; its result must not be dropped.
    if (ph.state !== battle) set({ battle: ph.state });
    proceed();
  }
}

function scheduleAiTurn(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  sessionId: number,
  delayMs: number
): void {
  clearPendingAiSchedule();
  const battle = get().battle;
  if (!battle || battle.status !== 'ongoing' || (battle.sessionId ?? activeBattleSessionId) !== sessionId) {
    return;
  }
  const turnKey = getBattleTurnKey(battle);
  if (aiTurnInFlightKey === turnKey || scheduledAdvanceTurnKey === turnKey) {
    return;
  }
  const token = nextAiScheduleToken++;
  battleTurnPhase = 'ai_scheduled';
  const timer = setTimeout(() => {
    activeBattleTimers.delete(timer);
    if (pendingAiSchedule?.token !== token) return;
    pendingAiSchedule = null;
    if (activeBattleSessionId !== sessionId) return;
    runEnemyTurnLoop(get, set, sessionId);
  }, delayMs);
  activeBattleTimers.add(timer);
  pendingAiSchedule = { timer, sessionId, turnKey, token };
}

function finishActionAfterCast(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  sessionId: number,
  resultState: BattleState,
  hadKill: boolean,
  castWaitMs: number
): void {
  const speedFactor = battleSpeedFactor(get().battleSpeed);
  if (resultState.status !== 'ongoing') {
    const endWait = Math.max(120, castWaitMs) + (hadKill ? Math.round(550 * speedFactor) : 0);
    scheduleBattleTimeout(sessionId, endWait, () => {
      const latest = get().battle;
      if (!latest || (latest.sessionId ?? activeBattleSessionId) !== sessionId) return;
      checkBattleResolution(get, set, 120);
    });
    return;
  }
  const totalDelay = Math.max(120, castWaitMs) + (hadKill ? Math.round(350 * speedFactor) : 0);
  schedulePostActionAdvance(get, set, totalDelay);
}

function schedulePostActionAdvance(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  delayMs: number
): void {
  clearPendingAiSchedule();
  const { battle, activeMod } = get();
  if (!battle || battle.status !== 'ongoing') return;
  const sessionId = battle.sessionId ?? activeBattleSessionId;
  const turnKey = getBattleTurnKey(battle);
  if (scheduledAdvanceTurnKey === turnKey) return;
  scheduledAdvanceTurnKey = turnKey;
  battleTurnPhase = 'advancing';

  scheduleBattleTimeout(sessionId, delayMs, () => {
    const latest = get().battle;
    if (
      !latest ||
      (latest.sessionId ?? activeBattleSessionId) !== sessionId ||
      latest.status !== 'ongoing' ||
      getBattleTurnKey(latest) !== turnKey
    ) {
      return;
    }
    scheduledAdvanceTurnKey = null;
    aiTurnInFlightKey = null;
    const next = advanceTurn(latest, activeMod, get().modExtensionRuntime);
    set({
      battle: next,
      lastMovePath: null,
      battlePopupDelayMs: 0,
      battleUi: { mode: 'animating' },
    });
    beginActiveTurn(get, set, sessionId);
  });
}

function runAITurnForUnit(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  sessionId: number
): void {
  const { battle, activeMod, battleSpeed } = get();
  if (
    !battle ||
    battle.status !== 'ongoing' ||
    (battle.sessionId ?? activeBattleSessionId) !== sessionId
  ) {
    return;
  }
  const unit = getActiveUnit(battle);
  if (!unit || unit.hasActed) return;
  const turnKey = getBattleTurnKey(battle);
  if (aiTurnInFlightKey === turnKey || scheduledAdvanceTurnKey === turnKey) return;
  aiTurnInFlightKey = turnKey;

  const hooks = get().modExtensionRuntime;
  let decision: ReturnType<typeof computeBestAIAction>;
  try {
    decision = computeBestAIAction(battle, unit.unitId, activeMod, hooks);
  } catch (err) {
    console.error('[BattleAI] computeBestAIAction failed:', err);
    aiTurnInFlightKey = null;
    if (!isUnitAIControlled(unit, get().autoBattle) && !unit.hasActed) {
      battleTurnPhase = 'manual';
      set({ battleUi: { mode: 'menu' } });
    } else {
      schedulePostActionAdvance(get, set, Math.round(350 * battleSpeedFactor(battleSpeed)));
    }
    return;
  }
  let cur = battle;
  let movedSteps = 0;

  if (decision.moveTo && !unit.hasMoved) {
    const moveRes = executeMove(cur, unit.unitId, decision.moveTo, activeMod, hooks);
    if (moveRes.ok) {
      cur = moveRes.state;
      movedSteps = Math.max(1, (moveRes.path?.length ?? 2) - 1);
      battleTurnPhase = 'ai_moving';
      set({
        battle: cur,
        battleUi: { mode: 'animating' },
        battlePopupDelayMs: 0,
        lastMovePath: moveRes.path
          ? { unitId: unit.unitId, path: moveRes.path, key: Date.now() }
          : null,
      });
    }
  }

  const executeStep2 = () => {
    const curBattle = get().battle;
    if (
      !curBattle ||
      (curBattle.sessionId ?? activeBattleSessionId) !== sessionId ||
      curBattle.status !== 'ongoing'
    ) {
      return;
    }
    const curActive = getActiveUnit(curBattle);
    if (!curActive) {
      aiTurnInFlightKey = null;
      schedulePostActionAdvance(get, set, Math.round(350 * battleSpeedFactor(get().battleSpeed)));
      return;
    }
    // Player cancelled auto-battle while AI was walking their unit: immediately hand control back
    // (turnStartPos is already saved, so the player can choose an action or undo the move).
    if (movedSteps > 0 && !curActive.hasActed && !isUnitAIControlled(curActive, get().autoBattle)) {
      aiTurnInFlightKey = null;
      battleTurnPhase = 'manual';
      set({ battleUi: { mode: 'menu' } });
      return;
    }
    battleTurnPhase = 'acting';
    let after = curBattle;
    let acted = false;
    let hadKill = false;
    const speedNow = get().battleSpeed;
    const speedFactor = battleSpeedFactor(speedNow);
    try {

    if (decision.actionKind === 'wait') {
      const res = deferTurnWait(after, unit.unitId, activeMod, hooks);
      if (res.deferred) {
        set({ battle: res.state, lastMovePath: null, battlePopupDelayMs: 0, battleUi: { mode: 'animating' } });
        aiTurnInFlightKey = null;
        beginActiveTurn(get, set, sessionId);
        return;
      }
    } else if (decision.actionKind === 'custom' && decision.customId) {
      const res = executeAICustomAction(after, unit.unitId, decision.customId, decision.targetPos, hooks);
      if (res.ok) {
        const durationMs = Math.round(700 * speedFactor);
        set({ battle: res.state, battlePopupDelayMs: 0 });
        const killed = res.state.units.some((u) => !u.alive && after.units.find((o) => o.unitId === u.unitId)?.alive);
        const turnKeyNow = getBattleTurnKey(res.state);
        aiCustomRedecide = aiCustomRedecide.key === turnKeyNow ? { key: turnKeyNow, count: aiCustomRedecide.count + 1 } : { key: turnKeyNow, count: 1 };
        if (res.state.units.find((u) => u.unitId === unit.unitId)?.hasActed || aiCustomRedecide.count > 8) {
          finishActionAfterCast(get, set, sessionId, res.state, killed, durationMs);
        } else {
          // The MOD kept the turn open: decide again on the new state (respecting auto-battle cancellation).
          aiTurnInFlightKey = null;
          const afterActive = getActiveUnit(res.state);
          if (afterActive && !afterActive.hasActed && !isUnitAIControlled(afterActive, get().autoBattle)) {
            battleTurnPhase = 'manual';
            set({ battleUi: { mode: 'menu' } });
          } else {
            scheduleAiTurn(get, set, sessionId, durationMs);
          }
        }
        return;
      }
    } else if (decision.actionKind === 'item' && decision.itemId) {
      const runtimeNow = get().runtime;
      // A unit with its own supply spends from it; other party members use the shared bag;
      // anyone else (an enemy without `items`) uses the item without spending anything.
      const ownBag = after.units.find((u) => u.unitId === unit.unitId)?.items;
      const usesBag = !ownBag && unit.team === 'player' && Boolean(runtimeNow);
      const bag = ownBag ?? (usesBag && runtimeNow ? runtimeNow.inventory : [{ itemId: decision.itemId, count: 1 }]);
      const targetPos = decision.targetPos ?? { col: unit.col, row: unit.row };
      const { result, inventory } = executeItemInBattle(after, unit.unitId, decision.itemId, targetPos, bag, activeMod, Math.random, hooks);
      if (result.ok && ownBag) {
        result.state = {
          ...result.state,
          units: result.state.units.map((u) => (u.unitId === unit.unitId ? { ...u, items: inventory } : u)),
        };
      }
      if (result.ok) {
        const itemDef = activeMod.items.find((i) => i.id === decision.itemId);
        const isAnqi = itemDef?.type === 'hidden_weapon';
        audioEngine.playSfx(isAnqi ? 'slash' : 'heal');
        const behitDelayMs = Math.round((isAnqi ? 420 : 120) * speedFactor);
        const durationMs = Math.round((isAnqi ? 1050 : 750) * speedFactor);
        set({
          battle: result.state,
          ...(usesBag && runtimeNow ? { runtime: { ...runtimeNow, inventory } } : {}),
          battlePopupDelayMs: behitDelayMs,
          ...(isAnqi
            ? {
                pendingVfx: {
                  style: 'anqi',
                  skillName: itemDef?.name,
                  category: 'anqi',
                  weaponCode: 0,
                  fromCell: { col: unit.col, row: unit.row },
                  cells: [targetPos],
                  attackerUnitId: unit.unitId,
                  targetUnitIds: result.hitUnitIds,
                  impactDelayMs: behitDelayMs,
                  behitDelayMs,
                  durationMs,
                  key: Date.now(),
                },
              }
            : { battleUnitClipCue: { unitId: unit.unitId, clip: 'use_item', key: Date.now() } }),
        });
        finishActionAfterCast(get, set, sessionId, result.state, (result.killedUnitIds?.length ?? 0) > 0, durationMs);
        return;
      }
    } else if (decision.actionKind === 'heal' && decision.targetPos) {
      const healRes = executeHealAction(after, unit.unitId, decision.targetPos, activeMod, Math.random, hooks);
      if (healRes.ok) {
        after = healRes.state;
        acted = true;
        audioEngine.playSfx('heal');
        const behitDelayMs = Math.round(450 * speedFactor);
        const durationMs = Math.round(1050 * speedFactor);
        set({
          battle: after,
          battlePopupDelayMs: behitDelayMs,
          pendingVfx: healRes.castVfx
            ? {
                style: healRes.castVfx.style,
            ...supportActionSkillVfx(activeMod, 'heal'),
                skillName: tr('医疗'),
                category: 'heal',
                weaponCode: 0,
                fromCell: healRes.castVfx.from,
                cells: healRes.castVfx.cells,
                attackerUnitId: unit.unitId,
                impactDelayMs: behitDelayMs,
                behitDelayMs,
                durationMs,
                key: Date.now(),
              }
            : null,
        });
        finishActionAfterCast(get, set, sessionId, after, false, durationMs);
        return;
      }
    } else if (decision.actionKind === 'depoison' && decision.targetPos) {
      const depRes = executeDepoisonAction(after, unit.unitId, decision.targetPos, Math.random, hooks, activeMod);
      if (depRes.ok) {
        after = depRes.state;
        acted = true;
        audioEngine.playSfx('heal');
        const behitDelayMs = Math.round(450 * speedFactor);
        const durationMs = Math.round(1050 * speedFactor);
        set({
          battle: after,
          battlePopupDelayMs: behitDelayMs,
          pendingVfx: depRes.castVfx
            ? {
                style: depRes.castVfx.style,
            ...supportActionSkillVfx(activeMod, 'depoison'),
                skillName: tr('解毒'),
                category: 'heal',
                weaponCode: 0,
                fromCell: depRes.castVfx.from,
                cells: depRes.castVfx.cells,
                attackerUnitId: unit.unitId,
                impactDelayMs: behitDelayMs,
                behitDelayMs,
                durationMs,
                key: Date.now(),
              }
            : null,
        });
        finishActionAfterCast(get, set, sessionId, after, false, durationMs);
        return;
      }
    } else if (decision.actionKind === 'use_poison' && decision.targetPos) {
      const psnRes = executeUsePoison(after, unit.unitId, decision.targetPos, hooks, activeMod);
      if (psnRes.ok) {
        after = psnRes.state;
        acted = true;
        audioEngine.playSfx('poison');
        const behitDelayMs = Math.round(450 * speedFactor);
        const durationMs = Math.round(1050 * speedFactor);
        set({
          battle: after,
          battlePopupDelayMs: behitDelayMs,
          pendingVfx: psnRes.castVfx
            ? {
                style: psnRes.castVfx.style,
            ...supportActionSkillVfx(activeMod, 'use_poison'),
                skillName: tr('施毒'),
                category: 'poison',
                weaponCode: 0,
                fromCell: psnRes.castVfx.from,
                cells: psnRes.castVfx.cells,
                attackerUnitId: unit.unitId,
                targetUnitIds: psnRes.hitUnitIds,
                impactDelayMs: behitDelayMs,
                behitDelayMs,
                durationMs,
                key: Date.now(),
              }
            : null,
        });
        finishActionAfterCast(get, set, sessionId, after, false, durationMs);
        return;
      }
    } else if (decision.skillId && decision.targetPos) {
      const skillRes = executeSkill(
        after,
        unit.unitId,
        decision.skillId,
        decision.targetPos,
        activeMod,
        Math.random,
        false,
        hooks
      );
      if (skillRes.ok) {
        const skillDef = activeMod.skills.find((s) => s.id === (skillRes.castVfx?.skillId ?? decision.skillId));
        const timing = computeSkillTiming(skillDef, speedNow);
        after = skillRes.state;
        acted = true;
        hadKill = (skillRes.killedUnitIds?.length ?? 0) > 0;
        playSkillAudio(skillDef, skillRes.castVfx?.style ?? 'slash', timing.speedFactor);
        set({
          battle: after,
          battlePopupDelayMs: timing.behitDelayMs,
          pendingVfx: skillRes.castVfx
            ? {
                style: skillRes.castVfx.style,
                skillId: skillDef?.id,
                vfxConfig: skillDef?.vfxConfig,
                castVfx: skillDef?.castVfx,
                blockVfx: skillDef?.blockVfx,
                blockVfxAdd: skillDef?.blockVfxAdd,
                skillName: skillRes.castVfx.skillName ?? skillDef?.name,
                category: skillDef?.category,
                weaponCode: skillDef?.weaponCode,
                fromCell: skillRes.castVfx.from,
                cells: skillRes.castVfx.cells,
                attackerUnitId: unit.unitId,
                targetUnitIds: skillRes.hitUnitIds,
                impactDelayMs: timing.behitDelayMs,
                behitDelayMs: timing.behitDelayMs,
                durationMs: timing.durationMs,
                skillNameDelayMs: timing.skillNameDelayMs,
                isGhostShadowOn: skillDef?.isGhostShadowOn,
                ghostShadowColor: skillDef?.ghostShadowColor,
                key: Date.now(),
              }
            : null,
        });

        const extraCast = skillRes.extraCast;
        if (after.status === 'ongoing' && extraCast) {
          scheduleBattleTimeout(sessionId, timing.durationMs, () => {
            const curB = get().battle;
            if (!curB || (curB.sessionId ?? activeBattleSessionId) !== sessionId || curB.status !== 'ongoing') {
              return;
            }
            const t2 = computeSkillTiming(skillDef, get().battleSpeed);
            const r2 = executeSkill(
              curB,
              unit.unitId,
              extraCast.skillId,
              extraCast.targetPos,
              activeMod,
              Math.random,
              true,
              get().modExtensionRuntime
            );
            if (r2.ok) {
              playSkillAudio(skillDef, r2.castVfx?.style ?? 'slash', t2.speedFactor);
              set({
                battle: r2.state,
                battlePopupDelayMs: t2.behitDelayMs,
                pendingVfx: r2.castVfx
                  ? {
                      style: r2.castVfx.style,
                      skillId: skillDef?.id,
                      vfxConfig: skillDef?.vfxConfig,
                      castVfx: skillDef?.castVfx,
                      blockVfx: skillDef?.blockVfx,
                      blockVfxAdd: skillDef?.blockVfxAdd,
                      skillName: tr('{val}·左右互搏', { val: skillDef?.name ? tMod(skillDef.name) : tr('连击') }),
                      category: skillDef?.category,
                      weaponCode: skillDef?.weaponCode,
                      fromCell: r2.castVfx.from,
                      cells: r2.castVfx.cells,
                      attackerUnitId: unit.unitId,
                      targetUnitIds: r2.hitUnitIds,
                      impactDelayMs: t2.behitDelayMs,
                      behitDelayMs: t2.behitDelayMs,
                      durationMs: t2.durationMs,
                      skillNameDelayMs: t2.skillNameDelayMs,
                      isGhostShadowOn: skillDef?.isGhostShadowOn,
                      ghostShadowColor: skillDef?.ghostShadowColor,
                      key: Date.now() + 1,
                    }
                  : null,
              });
              const killed2 = hadKill || (r2.killedUnitIds?.length ?? 0) > 0;
              finishActionAfterCast(get, set, sessionId, r2.state, killed2, t2.durationMs);
              return;
            }
            finishActionAfterCast(get, set, sessionId, curB, hadKill, 120);
          });
          return;
        }
        finishActionAfterCast(get, set, sessionId, after, hadKill, timing.durationMs);
        return;
      }
    }

    if (!acted) {
      const restRes = executeRest(after, unit.unitId, activeMod, Math.random, hooks);
      if (restRes.ok) after = restRes.state;
      set({ battle: after, battlePopupDelayMs: 0 });
    }

    finishActionAfterCast(get, set, sessionId, after, hadKill, Math.round(500 * speedFactor));
    } catch (err) {
      console.error('[BattleAI] executeStep2 failed:', err);
      aiTurnInFlightKey = null;
      const latest = get().battle;
      const latestActive = latest ? getActiveUnit(latest) : null;
      if (latest && latest.status === 'ongoing' && latestActive && !latestActive.hasActed && !isUnitAIControlled(latestActive, get().autoBattle)) {
        battleTurnPhase = 'manual';
        set({ battleUi: { mode: 'menu' } });
      } else {
        schedulePostActionAdvance(get, set, Math.round(350 * speedFactor));
      }
    }
  };

  if (movedSteps > 0) {
    const speedFactor = battleSpeedFactor(battleSpeed);
    const moveWaitMs = Math.max(180, Math.round(movedSteps * 150 * speedFactor) + 80);
    scheduleBattleTimeout(sessionId, moveWaitMs, executeStep2);
  } else {
    executeStep2();
  }
}

function runEnemyTurnLoop(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  sessionId: number
): void {
  const { battle, autoBattle } = get();
  if (
    !battle ||
    battle.status !== 'ongoing' ||
    (battle.sessionId ?? activeBattleSessionId) !== sessionId
  ) {
    return;
  }
  const unit = getActiveUnit(battle);
  if (!unit) {
    schedulePostActionAdvance(get, set, Math.round(350 * battleSpeedFactor(get().battleSpeed)));
    return;
  }
  const turnKey = getBattleTurnKey(battle);
  if (unit.hasActed) {
    if (scheduledAdvanceTurnKey !== turnKey) {
      schedulePostActionAdvance(get, set, Math.round(250 * battleSpeedFactor(get().battleSpeed)));
    }
    return;
  }
  if (!isUnitAIControlled(unit, autoBattle)) {
    // Safety net: if auto-battle was cancelled before this callback fired, restore manual menu
    // instead of leaving battleUi permanently stuck in 'animating'.
    if (aiTurnInFlightKey !== turnKey && scheduledAdvanceTurnKey !== turnKey) {
      battleTurnPhase = 'manual';
      set({ battleUi: { mode: 'menu' } });
    }
    return;
  }
  runAITurnForUnit(get, set, sessionId);
}

function checkBattleResolution(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  overrideDelayMs?: number
): void {
  if (get().battleResultSummary) return;
  const { battle, runtime, activeMod } = get();
  if (!battle || battle.status === 'ongoing' || !runtime) return;
  const sessionId = battle.sessionId ?? activeBattleSessionId;

  const battleDef =
    get().activeBattleDef ?? activeMod.battles.find((b) => b.id === battle.battleId);
  let summaryLines: string[] = [];

  if (battle.status === 'victory') {
    audioEngine.playSfx('victory');
    const syncedParty = runtime.party.map((member) => {
      const unit = battle.units.find(
        (u) => u.team === 'player' && u.role.characterId === member.characterId
      );
      if (!unit) return member;
      return {
        ...unit.role,
        hp: Math.max(1, unit.role.hp),
      };
    });

    if (battleDef) {
      const unitExpBonus: Record<string, number> = {};
      for (const u of battle.units) {
        if (u.team === 'player' && u.expGot) {
          unitExpBonus[u.role.characterId] = (unitExpBonus[u.role.characterId] ?? 0) + u.expGot;
        }
      }
      const rewards = applyBattleVictoryRewards(
        battleDef,
        syncedParty,
        runtime.inventory,
        activeMod,
        unitExpBonus,
        get().modExtensionRuntime,
        battle
      );
      summaryLines = rewards.logs;
      const latestRuntime = get().runtime ?? runtime;
      set({
        runtime: {
          ...latestRuntime,
          party: rewards.party,
          allRoles: syncPartyToAllRoles(latestRuntime.allRoles, rewards.party),
          inventory: rewards.inventory,
          silver: latestRuntime.silver + rewards.silverGain,
        },
      });
    } else {
      const latestRuntime = get().runtime ?? runtime;
      set({
        runtime: {
          ...latestRuntime,
          party: syncedParty,
          allRoles: syncPartyToAllRoles(latestRuntime.allRoles, syncedParty),
        },
      });
    }
  } else if (battle.status === 'defeat') {
    audioEngine.playSfx('defeat');
    summaryLines = [tr('胜败乃兵家常事，幸得脱险保住性命。')];
    // Only the members who fought are left at 1 HP (keeping the rest of their battle state, like
    // the victory sync); party members who stayed out of the fight keep their HP.
    const revived = runtime.party.map((member) => {
      const unit = battle.units.find(
        (u) => u.team === 'player' && u.role.characterId === member.characterId
      );
      return unit ? { ...unit.role, hp: 1 } : member;
    });
    set({
      runtime: {
        ...runtime,
        party: revived,
        allRoles: syncPartyToAllRoles(runtime.allRoles, revived),
      },
    });
  } else {
    summaryLines = [tr('全队撤离战场。')];
  }

  const outcome = battle.status;
  // Any outcome: the MOD may settle the fight its own way (partial EXP on defeat, restoring
  // temporary stats, records...) after the engine's own results above.
  const endHooks = get().modExtensionRuntime;
  if (endHooks?.hasHook('battle.onBattleEnd')) {
    const rt = get().runtime ?? runtime;
    const res = endHooks.invokeHookSync(
      'battle.onBattleEnd',
      {
        state: battle,
        battleDef: battleDef ?? undefined,
        outcome,
        party: rt.party,
        inventory: rt.inventory,
        silver: rt.silver,
        logs: summaryLines,
      },
      () => ({})
    ) as {
      party?: RoleInstance[];
      inventory?: InventoryEntry[];
      silverGain?: number;
      logs?: string[];
    } | null;
    if (res && typeof res === 'object') {
      // Re-read runtime AFTER the hook so flags / modData mutated inside battle.onBattleEnd (e.g. weatherid) are never rolled back.
      const latestRt = get().runtime ?? rt;
      const party = Array.isArray(res.party)
        ? // Only updates existing members (matched by characterId); joining/leaving uses the story API.
          latestRt.party.map((prev) => {
            const p = res.party!.find((r) => String(r?.characterId) === prev.characterId);
            return p ? { ...prev, ...p, characterId: prev.characterId, skills: (p.skills ?? prev.skills).map((sk) => ({ ...sk })) } : prev;
          })
        : latestRt.party;
      const inventory = Array.isArray(res.inventory)
        ? res.inventory
            .map((e) => ({ itemId: String(e.itemId), count: Math.trunc(Number(e.count) || 0) }))
            .filter((e) => e.count > 0)
        : latestRt.inventory;
      const silverGain = Math.trunc(Number(res.silverGain) || 0);
      set({
        runtime: { ...latestRt, party, inventory, silver: Math.max(0, latestRt.silver + silverGain), allRoles: syncPartyToAllRoles(latestRt.allRoles, party) },
      });
      if (Array.isArray(res.logs)) summaryLines = res.logs.map(String);
    }
  }
  const finishDelayMs = overrideDelayMs ?? Math.round(380 * battleSpeedFactor(get().battleSpeed));
  scheduleBattleTimeout(sessionId, finishDelayMs, () => {
    if (get().battle?.sessionId !== sessionId) return;
    set({
      battleResultSummary: {
        battleName: battle.battleName,
        outcome,
        lines: summaryLines.length > 0 ? summaryLines : [tr('战斗结束')],
        resolve: () => {
          clearBattleTimers();
          activeBattleSessionId++;
          battleVisualReadyResolver = null;
          pendingVisualReadyBattleKey = null;
          const curScene = get().getCurrentScene();
          const fallbackBgm = resolveFallbackBgm(get().activeMod, curScene);
          restorePreBattleBgm(fallbackBgm);
          set({
            battleResultSummary: null,
            battle: null,
            activeBattleDef: null,
            battleBanner: null,
            battleLastSkillByUnit: {},
            autoBattle: false,
            battleUi: { mode: 'menu' },
          });
          battlePromiseResolver?.(outcome);
          battlePromiseResolver = null;
        },
      },
    });
  });
}

// Settle `await openPanel(...)` once its panel leaves the screen: closed, replaced, or reset.
useGameStore.subscribe((state, prev) => {
  const before = prev.activeCustomPanel?.panelId;
  if (before && before !== state.activeCustomPanel?.panelId) customPanelResults.settle(before);
});

// "Held by" marks follow the party's equipment slots. Finishing a manual after a battle, or a MOD that
// clears a slot itself, would otherwise leave the item locked to its last holder.
useGameStore.subscribe((state, prev) => {
  const rt = state.runtime;
  const before = prev.runtime?.party;
  if (!rt || !before || rt.party === before) return;
  const holds = (party: RoleInstance[], ownerId: string, itemId: string) => {
    const role = party.find((r) => r.characterId === ownerId);
    return role && [role.weaponId, role.armorId, role.xiulianItemId].includes(itemId);
  };
  const freed = Object.entries(rt.itemOwners).filter(
    ([itemId, ownerId]) => holds(before, ownerId, itemId) && holds(rt.party, ownerId, itemId) === false
  );
  if (!freed.length) return;
  const itemOwners = { ...rt.itemOwners };
  for (const [itemId] of freed) delete itemOwners[itemId];
  useGameStore.setState({ runtime: { ...rt, itemOwners } });
});
