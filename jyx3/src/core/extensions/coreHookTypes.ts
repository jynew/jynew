import type { BattleState, BattleUnit, BattleUnitPatch, CombatPopup, GridCoord } from '../battle/battleEngine';
import type { ModPackage } from '../schema/modSchema';
import type { RoleInstance } from '../schema/saveSchema';

/**
 * Pure TypeScript types for JYX3 MOD Core Extensions & Custom Lua APIs.
 * ZERO `wasmoon` / React / Three / DOM imports so `roleLogic.ts` and `battleEngine.ts`
 * remain 100% pure and lightweight.
 */

export type CoreHookCategory = 'rpg' | 'battle' | 'bridge' | 'game' | 'console' | 'ui';

export interface CoreHookSpec {
  name: string;
  category: CoreHookCategory;
  kind: 'override' | 'event';
  signature: string;
  ctxDescription: string;
  returnDescription: string;
  description: string;
  example: string;
  jyx2Equivalent?: string;
}

export interface CustomLuaApiMeta {
  name: string;
  signature?: string;
  params?: string[];
  detail?: string;
  doc?: string;
  snippet?: string;
  async?: boolean;
  scriptKey?: string;
  line?: number;
}

export interface CustomConsoleCommandMeta {
  name: string;
  usage?: string;
  description?: string;
  scriptKey?: string;
}

export interface RegisteredHookSummary {
  hookName: string;
  id: string;
  priority: number;
  scriptKey?: string;
}

export interface ModExtensionDiagnostic {
  scriptKey: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  source:
    | 'lua-syntax'
    | 'ts-syntax'
    | 'ts-type'
    | 'jyx3-hook'
    | 'jyx3-api'
    | 'jyx3-require'
    | 'jyx3-sandbox'
    | 'jyx3-engine'
    | 'jyx3-runtime';
}

export interface ModExtensionLogEntry {
  level: 'info' | 'warn' | 'error';
  message: string;
  timestamp: number;
  scriptKey?: string;
}

export interface RolePanelExtraTab {
  id: string;
  title: string;
  lines: string[];
}

export interface RolePanelExtraAction {
  id: string;
  label: string;
  actionApi: string;
  disabled?: boolean;
}

export interface RolePanelExtraData {
  extraLines?: string[];
  tabs?: RolePanelExtraTab[];
  actions?: RolePanelExtraAction[];
  maxSkillCount?: number;
  skillNotes?: Record<string, string>;
}

export interface BattleHudExtraBadge {
  label: string;
  value: string;
  color?: string;
}

export interface BattleHudExtraData {
  badges?: BattleHudExtraBadge[];
  unitBadges?: Record<string, string[]>;
  activeHurtText?: string;
  hpColor?: string;
}

export interface MainHudExtraButton {
  id: string;
  label: string;
  actionApi: string;
}

export interface MainHudExtraData {
  statusText?: string;
  difficultyBadge?: string;
  quickButtons?: MainHudExtraButton[];
}

export interface ShopConfigExtension {
  title?: string;
  currencyLabel?: string;
  currencyAmount?: number;
  items?: Array<{ itemId: string; price: number; stock: number }>;
  customBuyApi?: string;
}

export interface VersionBannerExtension {
  text?: string;
  extraButtons?: Array<{ id: string; label: string; actionApi: string }>;
}

export type LoadingScreenKind = 'scene' | 'battle' | 'mod';
export type LoadingScreenTheme = 'poster' | 'minimal' | 'cinematic';

export interface LoadingScreenContext {
  /** Whether loading an exploration scene, tactical battle, or initial MOD package. */
  kind: LoadingScreenKind;
  /** Target scene ID when entering a scene or battle arena. */
  sceneId?: string;
  /** Resolved target scene name (e.g. `"南贤居"` / `"大地图"`). */
  sceneName?: string;
  /** Target battle ID when entering a tactical battle. */
  battleId?: string;
  /** Target battle name when entering a tactical battle. */
  battleName?: string;
  /** Default poster background URL resolved from MOD metadata (`titleBgUrl` or built-in banner). */
  defaultPosterUrl?: string;
  /** Active MOD metadata snapshot. */
  mod: {
    id: string;
    name: string;
    version: string;
    author: string;
    description: string;
  };
  /** Current runtime snapshot (party, flags, silver, etc.) when available. */
  runtime?: Record<string, unknown>;
}

export interface LoadingScreenConfig {
  /** Custom background image URL or local MOD asset path (e.g. `"assets/ui/loading.png"`). Pass `""` to hide poster image. */
  backgroundUrl?: string;
  /** Background image object-fit mode (default `'contain'` to display the full poster without cropping). */
  backgroundFit?: 'cover' | 'contain';
  /** Solid color or CSS gradient behind/instead of the background image (default `'#11100e'`). */
  backgroundColor?: string;
  /** Darkness of the ink overlay over the poster (`0..1`, default `0.42`). */
  overlayOpacity?: number;
  /** Custom logo image URL or local MOD asset path. Pass `""` to hide default MOD logo. */
  logoUrl?: string;
  /** Primary title displayed on the loading screen. */
  title?: string;
  /** Optional subtitle / poetic tagline shown below the title. */
  subtitle?: string;
  /** Vertical seal text (default `'战阵'` / `'江湖'` / `'启程'`). Pass `""` to hide seal. */
  seal?: string;
  /** Single tip/hint text displayed near the bottom. */
  tip?: string;
  /** Optional array of tips — engine picks one deterministically per load transition when `tip` is omitted. */
  tips?: string[];
  /** Status label shown beside the progress shimmer (default `'载入中…'`). */
  loadingText?: string;
  /** Visual layout preset (`'poster'` full-bleed default | `'minimal'` clean ink | `'cinematic'` letterboxed). */
  theme?: LoadingScreenTheme;
  /** Optional accent color for progress shimmer & hairline accents (e.g. `'#f2cf87'`). */
  accentColor?: string;
  /** Set `true` to hide the bottom animated progress shimmer bar. */
  hideProgressBar?: boolean;
}

export interface ModAudioSynthStep {
  /** Oscillator frequency in Hz (`0` or `wave: 'noise'` = filtered noise burst). */
  freq: number;
  /** Optional target frequency to glide toward over `duration` seconds. */
  freqEnd?: number;
  /** Delay in seconds from start of cue (default `0`). */
  delay?: number;
  /** Duration in seconds (default `0.22`). */
  duration?: number;
  /** Peak gain `0..1` relative to global SFX volume (default `0.24`). */
  gain?: number;
  /** Waveform (`'sine' | 'triangle' | 'sawtooth' | 'square' | 'noise'`, default `'sine'`). */
  wave?: 'sine' | 'triangle' | 'sawtooth' | 'square' | 'noise';
}

export interface ModAudioClipOptions {
  /** Delay in seconds before playback starts. */
  delay?: number;
  /** Volume multiplier (`0..1.5`) applied on top of global SFX volume. */
  volume?: number;
  /** Playback pitch / speed multiplier (`0.5..2.0`). */
  pitch?: number;
  /** Procedural WebAudio synth fallback if the local MOD audio clip is unavailable. */
  fallbackSynth?: ModAudioSynthStep[];
}

export interface CustomPanelAudioCue {
  /** Local MOD asset path (`assets/audio/xxx.wav`), semantic SFX (`click`/`chest`), or URL. */
  clip?: string;
  volume?: number;
  pitch?: number;
  /** Procedural WebAudio synth fallback (or standalone synth sound when `clip` is omitted). */
  synth?: ModAudioSynthStep[];
}

export type CustomPanelRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';
export type CustomPanelTheme = 'ink' | 'ritual';

export interface CustomPanelAction {
  id: string;
  label: string;
  actionApi: string;
  actionArgs?: unknown[];
  tone?: 'primary' | 'secondary' | 'danger' | 'gold';
  disabled?: boolean;
  closeAfter?: boolean;
  /** Optional MOD audio cue triggered when the player clicks this action. */
  sfx?: string | CustomPanelAudioCue;
}

export interface CustomPanelCardItem {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  badge?: string;
  badgeColor?: string;
  active?: boolean;
  locked?: boolean;
  tags?: string[];
  meta?: string;
  action?: CustomPanelAction;
  /** Visual rarity tier for ornamental framing and stamp tinting. */
  rarity?: CustomPanelRarity;
  /** Display label for the rarity stamp (e.g. `'传说'`, `'史诗'`). */
  rarityLabel?: string;
  /** Calligraphic single-character emblem displayed in an ink medallion. */
  glyph?: string;
  /** Optional custom MOD image path (`assets/ui/...`) or URL. */
  artUrl?: string;
  /** Optional item icon ID rendered via `ItemArt`. */
  itemIconId?: string;
  /** Optional character portrait ID rendered via `Portrait`. */
  portraitId?: string;
  /** Optional accent color for medallion & progress dots. */
  accentColor?: string;
  /** Optional level indicator (renders cultivation realm pips when paired with `maxLevel`). */
  level?: number;
  maxLevel?: number;
}

export interface CustomPanelDraftCard {
  id: string;
  title: string;
  subtitle?: string;
  category?: string;
  rarity?: CustomPanelRarity;
  rarityLabel?: string;
  glyph?: string;
  artUrl?: string;
  itemIconId?: string;
  portraitId?: string;
  /** Prominent highlight callout strip (e.g. `'全队暴击 +22%'`). */
  highlight?: string;
  description?: string;
  /** Optional poetic wuxia flavor line rendered at card bottom. */
  flavor?: string;
  tags?: string[];
  badge?: string;
  cardBackTitle?: string;
  cardBackSubtitle?: string;
  disabled?: boolean;
  disabledReason?: string;
  action: CustomPanelAction;
}

export interface CustomPanelDraftSfx {
  open?: string | CustomPanelAudioCue;
  deal?: string | CustomPanelAudioCue;
  hover?: string | CustomPanelAudioCue;
  flip?: string | CustomPanelAudioCue;
  select?: string | CustomPanelAudioCue;
  revealByRarity?: Partial<Record<CustomPanelRarity, string | CustomPanelAudioCue>>;
}

export interface CustomPanelListItem {
  id?: string;
  label: string;
  value?: string;
  description?: string;
  badge?: string;
  action?: CustomPanelAction;
}

export type CustomPanelWidget =
  | {
      kind: 'banner';
      title: string;
      subtitle?: string;
      badge?: string;
      tone?: 'gold' | 'crimson' | 'jade' | 'violet';
      action?: CustomPanelAction;
    }
  | {
      kind: 'stats';
      columns?: 2 | 3 | 4;
      items: Array<{ label: string; value: string; sub?: string; color?: string }>;
    }
  | {
      kind: 'progress';
      label: string;
      value: number;
      max: number;
      hint?: string;
      color?: string;
    }
  | { kind: 'text'; lines: string[] }
  | { kind: 'cards'; columns?: 1 | 2 | 3; items: CustomPanelCardItem[] }
  | {
      kind: 'cardDraft';
      draftId: string;
      prompt?: string;
      hint?: string;
      revealMode?: 'flip' | 'instant';
      revealAllLabel?: string;
      cardBackTitle?: string;
      selectedCardId?: string;
      sfx?: CustomPanelDraftSfx;
      cards: CustomPanelDraftCard[];
    }
  | { kind: 'list'; items: CustomPanelListItem[] }
  | { kind: 'actions'; align?: 'left' | 'center' | 'right'; items: CustomPanelAction[] }
  | { kind: 'divider'; label?: string };

export interface CustomPanelTab {
  id: string;
  title: string;
  badge?: string;
  widgets: CustomPanelWidget[];
}

export interface CustomPanelSpec {
  id: string;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  closable?: boolean;
  /** Visual aesthetic preset: `'ink'` (Xuan rice-paper scroll, default) or `'ritual'` (obsidian-gold altar). */
  theme?: CustomPanelTheme;
  /** Vertical cinnabar seal stamp text (1–2 CJK characters, e.g. `'气运'`, `'天命'`). */
  seal?: string;
  /** Optional subtle note rendered on the left side of the footer bar. */
  footerHint?: string;
  /** Optional MOD audio cue played once when this panel opens. */
  openSfx?: string | CustomPanelAudioCue;
  /** Optional custom API invoked if the player dismisses the panel via close button, Esc, or backdrop. */
  onCloseApi?: string;
  onCloseArgs?: unknown[];
  headerBadges?: Array<{ label: string; value: string; color?: string }>;
  tabs?: CustomPanelTab[];
  activeTabId?: string;
  widgets?: CustomPanelWidget[];
  footerActions?: CustomPanelAction[];
}

export interface DamageHookResult {
  damage: number;
  popupText?: string;
  popupTone?: CombatPopup['tone'];
  dodged?: boolean;
  immune?: boolean;
  reflectDamage?: number;
  lifestealHp?: number;
  extraPopups?: Array<{ col?: number; row?: number; unitId?: string; text: string; tone?: CombatPopup['tone'] }>;
  logs?: string[];
  /** Internal injury added to the target this hit (default `floor(damage / 10)`). */
  hurt?: number;
  /** Poison added to the target this hit (default: the skill's poison formula). */
  poison?: number;
  /** MP change of the target (negative drains, e.g. 吸星). */
  targetMpDelta?: number;
  /** MP change of the caster. */
  casterMpDelta?: number;
  /** Max MP change of the caster (e.g. 北冥 growth). */
  casterMaxMpDelta?: number;
  /**
   * Damage dealt to other units instead of / besides the target (guarding, taking the blow,
   * moving the hit). The engine applies it, shows the popup and runs the death flow.
   */
  redirect?: Array<{ unitId: string; damage: number; popupText?: string }>;
  /** Units that lose their next turn (e.g. the guard who stepped in). */
  endUnitTurn?: string[];
}

/** `BattleUnit.tags` key: the unit skips its next turn once (set by `endUnitTurn`, or by MODs). */
export const SKIP_NEXT_TURN_TAG = 'engine.skipNextTurn';
/**
 * Lightweight synchronous hook invoker interface accepted by `roleLogic.ts`,
 * `battleEngine.ts`, and React UI components without depending on `wasmoon`.
 */
export interface CoreHookInvoker {
  hasHook(hookName: string): boolean;
  invokeHookSync<TCtx extends Record<string, unknown>, TRes>(
    hookName: string,
    ctx: TCtx,
    defaultImpl: (ctx: TCtx) => TRes
  ): TRes;
  emitHookSync<TCtx extends Record<string, unknown>>(hookName: string, ctx: TCtx): void;
  /**
   * Optional binding invoked by `battleEngine.ts` while executing battle hooks so
   * `jyx3.battle.*` calls read and mutate the live in-flight `BattleState`.
   */
  withActiveBattle?<T>(state: BattleState, fn: () => T): T;
}

/**
 * Host runtime adapter supplied by `gameStore` (or headless test harness) to `ModExtensionRuntime`.
 */
export interface ModExtensionHostAdapter {
  getMod: () => ModPackage;
  getSceneId?: () => string;
  getSilver?: () => number;
  setSilver?: (amount: number) => void;
  getParty?: () => RoleInstance[];
  getRole?: (roleId: string) => RoleInstance | undefined;
  updateRole?: (roleId: string, patch: Partial<RoleInstance>) => boolean;
  getInventory?: () => Array<{ itemId: string; count: number }>;
  getItemCount?: (itemId: string) => number;
  addItem?: (itemId: string, count: number, showHint?: boolean) => void;
  getFlag?: (key: string) => string;
  setFlag?: (key: string, val: string) => void;
  getFlagInt?: (key: string) => number;
  setFlagInt?: (key: string, val: number) => void;
  getModData?: (key: string) => unknown;
  setModData?: (key: string, val: unknown) => void;
  appendLog?: (text: string) => void;
  getLogs?: () => string[];
  toast?: (msg: string, tone?: 'info' | 'success' | 'warn') => void;
  autoSave?: () => void;
  teleport?: (sceneId: string) => void;

  // Battle runtime helpers (live battle state when in combat)
  isInBattle?: () => boolean;
  getBattleUnits?: () => BattleUnit[];
  /** The whole live battle (grid, units, round) for read-only queries outside battle hooks. */
  getBattleState?: () => BattleState | null;
  getBattleUnit?: (unitId: string) => BattleUnit | undefined;
  getBattleUnitByRole?: (roleId: string) => BattleUnit | undefined;
  setUnitBuff?: (unitId: string, buffId: string, stacks: number) => number;
  addUnitBuff?: (unitId: string, buffId: string, delta: number) => number;
  removeUnitBuff?: (unitId: string, buffId: string) => void;
  clearUnitBuffs?: (unitId: string, prefix?: string) => void;
  getUnitBuff?: (unitId: string, buffId: string) => number;
  getUnitBuffs?: (unitId: string) => Record<string, number>;
  getUnitTag?: (unitId: string, key: string) => unknown;
  setUnitTag?: (unitId: string, key: string, val: unknown) => void;
  queueExtraTurn?: (unitId: string) => boolean;
  spawnBattleUnit?: (opts: {
    characterId: string;
    team?: 'player' | 'enemy';
    col?: number;
    row?: number;
    hpRatio?: number;
    attrScale?: number;
    unitId?: string;
    name?: string;
  }) => BattleUnit | null;
  addBattlePopup?: (
    col: number,
    row: number,
    text: string,
    tone?: CombatPopup['tone']
  ) => void;
  addBattleLog?: (text: string) => void;
  setBattleAmbientVfx?: (ids: string[]) => void;
  updateBattleUnit?: (unitId: string, patch: BattleUnitPatch) => boolean;

  // Cross-save MOD persistent storage (NG+ / 周目 / global unlocks)
  storageGet?: (key: string) => unknown;
  storageSet?: (key: string, value: unknown) => void;
  storageRemove?: (key: string) => void;
  storageKeys?: () => string[];
  storageClear?: () => void;

  // Declarative custom MOD UI panels (`jyx3.ui.*`)
  openCustomPanel?: (panelId: string, params?: Record<string, unknown>) => void;
  closeCustomPanel?: (panelId?: string) => void;
  refreshCustomPanel?: () => void;
  getOpenCustomPanelId?: () => string | null;

  // Audio playback (`jyx3.audio.*`)
  playAudioClip?: (path: string, opts?: ModAudioClipOptions) => void;
  playAudioSfx?: (kind: string) => void;
  playAudioWave?: (waveId: number) => void;
  playAudioBgm?: (track: string) => void;
  playAudioSynth?: (steps: ModAudioSynthStep[], volume?: number) => void;
}

export interface BattleCoverHookCtx {
  casterPos: GridCoord;
  targetPos: GridCoord;
  skillId: string;
  skillLevel: number;
  coverType: string;
  cells: GridCoord[];
}

/**
 * Safely converts a Lua table returned by `wasmoon` (where empty `{}` arrives as `{}` rather
 * than `[]`) into a standard JS array. Pure TS — zero `wasmoon` dependency.
 */
export function toLuaArray<T>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (!val || typeof val !== 'object') return [];
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 0) return [];
  const numericEntries: Array<[number, T]> = [];
  for (const k of keys) {
    const idx = Number(k);
    if (Number.isInteger(idx) && idx >= 1) {
      numericEntries.push([idx, obj[k] as T]);
    }
  }
  numericEntries.sort((a, b) => a[0] - b[0]);
  return numericEntries.map((e) => e[1]);
}
