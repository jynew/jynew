import type { BattleState, BattleUnit, BattleUnitPatch, CombatPopup, GridCoord } from '../core/presets/classicWuxia/battleEngine';
import type {
  BattleHudExtraBadge,
  BattleHudExtraData,
  CoreHookCategory,
  CoreHookInvoker,
  CoreHookSpec,
  CustomConsoleCommandMeta,
  CustomLuaApiMeta,
  CustomPanelAction,
  CustomPanelAudioCue,
  CustomPanelCardItem,
  CustomPanelDraftCard,
  CustomPanelDraftSfx,
  CustomPanelListItem,
  CustomPanelRarity,
  CustomPanelSpec,
  CustomPanelTab,
  CustomPanelTheme,
  CustomPanelWidget,
  DamageHookResult,
  LoadingScreenConfig,
  LoadingScreenContext,
  LoadingScreenKind,
  LoadingScreenTheme,
  MainHudExtraButton,
  MainHudExtraData,
  ModAudioClipOptions,
  ModAudioSynthStep,
  ModExtensionDiagnostic,
  ModExtensionHostAdapter,
  ModExtensionLogEntry,
  RegisteredHookSummary,
  RolePanelExtraAction,
  RolePanelExtraData,
  RolePanelExtraTab,
  ShopConfigExtension,
  VersionBannerExtension,
} from '../core/extensions/coreHookTypes';
import type {
  BattleDef,
  CharacterDef,
  CustomFieldDef,
  CustomFieldType,
  CustomTableDef,
  CustomTableRow,
  ItemDef,
  ModPackage,
  ModRules,
  SceneDef,
  ShopDef,
  SkillDef,
  BuffDef,
  BuffStats,
} from '../core/schema/modSchema';
import type { BuffBadge, BuffStatTotals, BuffTickOutcome, ApplyBuffOptions } from '../core/battle/battleBuffs';
import type { InventoryEntry, RoleInstance } from '../core/schema/saveSchema';
import type { BattleOutcome, DynamicBattleConfig } from './story';
import type { ModVideoOptions, ModVideoOutcome } from '../core/extensions/coreHookTypes';
// Battle extension points (party select, spawn, action gating, support / item damage hooks).
export type {
  BattleActionKind,
  BattleExtraUnitSpec,
  BattleHudExtraAction,
  BattleInspectExtraData,
  BattlePartySelectConfig,
  MainHudCornerWidget,
  MainHudMinimapMarker,
  MainHudMinimapSpec,
  RoleSheetAttr,
  RoleSheetExtra,
  RoleSheetItemStyle,
  RoleSheetSkillStyle,
  RoleSheetSkillView,
  ConsumableEffectHookResult,
  SkillSupportHookResult,
  SpawnBattleUnitOptions,
} from '../core/extensions/coreHookTypes';

export type {
  ApplyBuffOptions,
  BuffBadge,
  BuffDef,
  BuffStats,
  BuffStatTotals,
  BuffTickOutcome,
  BattleDef,
  BattleHudExtraBadge,
  BattleHudExtraData,
  BattleState,
  BattleUnit,
  BattleUnitPatch,
  CharacterDef,
  CombatPopup,
  CoreHookCategory,
  CoreHookInvoker,
  CoreHookSpec,
  CustomConsoleCommandMeta,
  CustomFieldDef,
  CustomFieldType,
  CustomLuaApiMeta as CustomApiMeta,
  CustomPanelAction,
  CustomPanelAudioCue,
  CustomPanelCardItem,
  CustomPanelDraftCard,
  CustomPanelDraftSfx,
  CustomPanelListItem,
  CustomPanelRarity,
  CustomPanelSpec,
  CustomPanelTab,
  CustomPanelTheme,
  CustomPanelWidget,
  CustomTableDef,
  CustomTableRow,
  DamageHookResult,
  GridCoord,
  InventoryEntry,
  ItemDef,
  LoadingScreenConfig,
  LoadingScreenContext,
  LoadingScreenKind,
  LoadingScreenTheme,
  MainHudExtraButton,
  MainHudExtraData,
  ModAudioClipOptions,
  ModAudioSynthStep,
  ModExtensionDiagnostic,
  ModExtensionHostAdapter,
  ModExtensionLogEntry,
  ModPackage,
  ModRules,
  RegisteredHookSummary,
  RoleInstance,
  RolePanelExtraAction,
  RolePanelExtraData,
  RolePanelExtraTab,
  SceneDef,
  ShopConfigExtension,
  ShopDef,
  SkillDef,
  VersionBannerExtension,
};

export type {
  BeforeNewGameResult,
  CustomPanelBackground,
  CustomPanelGridCell,
  CustomPanelKeyBinding,
  CustomPanelLayerItem,
  ModHotkeyContext,
  ModHotkeySpec,
  ModNetErrorKind,
  ModNetRequest,
  ModNetResponse,
  ModSettingEntry,
  ModSettingValue,
  ModVideoOptions,
  ModVideoOutcome,
  MainHudExtraLine,
  MainHudPartyCard,
  RolePanelExtraTag,
  RollPanelExtraData,
  StartNewGameOptions,
  TitleMenuButton,
} from '../core/extensions/coreHookTypes';

/**
 * Pure bridge host contract connecting story event scripts (`scripts/events/*.ts`)
 * to `gameStore` (or headless test harness). Identical 1:1 semantics to the legacy
 * `Jyx2LuaBridgeHost` so all migrated JYX2 / Sample / Roguelike scripts preserve exact logic.
 */
export interface ShowEndSceneOptions {
  title?: string;
  summary?: string;
  endingKind?: 'good' | 'neutral' | 'bad';
  seal?: string;
  lines?: string[];
  footer?: string;
  hideDefaultStats?: boolean;
  hideDefaultFooter?: boolean;
  scroll?: boolean;
  scrollDurationMs?: number;
  bgm?: string;
  sfx?: string | false;
  returnToTitleOnly?: boolean;
}

export interface StoryBridgeHost {
  currentSceneId: string;
  currentEventIndex: number;
  currentUseItemId?: string;
  talk: (roleId: number, content: string, talkName?: string, talkType?: number) => Promise<void>;
  askYesNo: (prompt: string) => Promise<boolean>;
  showSelectPanel: (roleId: number, prompt: string, options: string[]) => Promise<number>;
  showMessage: (msg: string) => Promise<void>;
  showToast: (msg: string) => void;
  showEthics: () => Promise<void>;
  showRepute: () => Promise<void>;
  weiShop: () => Promise<void>;
  openShop?: (shopId: string) => Promise<void>;
  tryBattle: (battleId: number) => Promise<boolean>;
  darkScene: () => Promise<void>;
  lightScene: () => Promise<void>;
  screenVignette: (on: boolean) => void;
  openScene: (sceneId: number) => Promise<void>;
  showEndScene: (opts?: ShowEndSceneOptions) => Promise<void>;
  backToMainMenu: () => void;
  playMusic: (musicId: number) => void;
  changeMMapMusic?: (musicId: number) => void;
  playWave: (waveId: number) => void;
  waitSeconds: (sec: number) => Promise<void>;

  addItem: (itemId: number, count: number, showHint: boolean) => void;
  haveItem: (itemId: number) => boolean;
  useItemMatch: (itemId: number) => boolean;

  join: (roleId: number, showHint: boolean) => void;
  leave: (roleId: number, showHint: boolean) => void;
  inTeam: (roleId: number) => boolean;
  teamIsFull: () => boolean;
  getTeamMembersCount: () => number;
  getTeamTotalLevel: () => number;
  getTeamMaxLevel: () => number;
  judgeFemaleInTeam: () => boolean;
  allLeave: () => void;
  rest: () => void;
  restFight?: () => void;
  restTeam: () => void;
  zeroAllMp: () => void;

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
  judgeWch?: (roleId: number, low: number, high: number) => boolean;
  judgeAttackPoison?: (roleId: number, low: number, high: number) => boolean;
  judgeSexual: (sex: number) => boolean;
  getRoleLevel: (roleId: number) => number;
  addLevelReturnUper?: (roleId: number, delta: number) => number;
  addExp: (roleId: number, delta: number, showHint: boolean) => void;
  addHp: (roleId: number, delta: number, showHint: boolean) => void;
  addMp: (roleId: number, delta: number, showHint: boolean) => void;
  addAttack: (roleId: number, delta: number) => void;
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
  addAttr: (roleId: number, attrName: string, delta: number, dispName: string) => void;
  learnMagic2: (roleId: number, magicId: number, noDisplay: number) => void;
  setOneMagic: (roleId: number, idx: number, magicId: number, level: number) => void;
  setPersonMpPro: (roleId: number, val: number) => void;
  setSexual: (roleId: number, val: number) => void;
  setOneUsePoi: (roleId: number, val: number) => void;
  npcGetItem: (roleId: number, itemId: number, count: number) => void;
  roleUseItem: (roleId: number, itemId: number) => void;
  roleUnequipItem?: (roleId: number, itemId: number) => void;

  setFlag: (key: string, val: string) => void;
  getFlag: (key: string) => string;
  setFlagInt: (key: string, val: number) => void;
  getFlagInt: (key: string) => number;

  modifyEvent: (
    scene: number,
    eventIndex: number,
    canPass: number,
    changeTo: number,
    interactiveEventId: number,
    useItemEventId: number,
    enterEventId: number,
    pic0: number,
    pic1: number,
    pic2: number,
    x: number,
    y: number,
    z: number
  ) => void | Promise<void>;
  judgeScenePic?: (scene: number, eventIndex: number, pic: number) => boolean;
  judgeEventNum: (eventIndex: number, value: number) => boolean;
  judgePointEventNum: (eventIndex: number, targetEvent: number, value: number) => boolean;
  add3EventNum: (scene: number, eventIndex: number, v1: number, v2: number, v3: number) => void;
  checkEventCount: (scene: number, eventIndex: number, targetEvent: number) => number;
  replaceSceneObject: (scene: string, objPath: string, state: string) => void;
  fixMapObject?: (key: string, val: string) => void;
  openAllScene: () => void;
  judge14BooksPlaced: () => boolean;
  askSoftStar: () => Promise<void>;
  fightForTop?: () => Promise<void>;
  checkBookAndRepute: () => boolean;
  dead: () => void;
  setRoleFace?: (dir: number) => void;
  cameraFollow?: (objPath: string) => void;
  cameraFollowPlayer?: () => void;
  walkFromTo?: (fromName: string, toName: string) => Promise<void>;
  playTimeline?: (
    name: string,
    playMode: number,
    isMovePlayer: boolean,
    tagRole: string,
    speed?: number,
    simple?: { hidePlayer: boolean; hideUI: boolean }
  ) => void | Promise<void>;
  stopTimeline?: (name: string) => void;
  movePlayer?: (targetName: string, parentPath?: string, targetObj?: string) => void;
  switchRoleAnimation?: (rolePath: string, animPath: string, scene?: string) => void;
  tryDynamicBattle?: (cfg: DynamicBattleConfig) => Promise<BattleOutcome>;
  getRoleConfig?: (roleId: number) => {
    id: number;
    name: string;
    level: number;
    maxHp: number;
    maxMp: number;
    skills: Array<{ skillId: string; level: number }>;
  } | null;
  getItemName?: (itemId: number) => string;
  autoSave?: () => void;
  playVideo?: (path: string, opts?: ModVideoOptions) => Promise<ModVideoOutcome>;
  openPanel?: (panelId: string, params?: Record<string, unknown>) => Promise<unknown>;
  closePanel?: (panelId?: string, result?: unknown) => void;
}
