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

/** A page of rich-text lines next to the martial-arts list (party sheet, battle inspect panel). */
export interface RolePanelExtraTab {
  id: string;
  title: string;
  lines: string[];
  /** Shown greyed out and not selectable. */
  disabled?: boolean;
  /** Tooltip explaining why the page is disabled. */
  reason?: string;
}

export interface RolePanelExtraAction {
  id: string;
  label: string;
  actionApi: string;
  disabled?: boolean;
  /** Tooltip. */
  hint?: string;
  /** Where to render the action in the character sheet: `'body'` (default, scroll area) or `'footer'` (inline with Heal/Depoison). */
  placement?: 'body' | 'footer';
}

/**
 * One cell of a MOD-laid-out attribute grid (`attrs` of `ui.getRolePanelExtra` /
 * `ui.getBattleInspectExtra`). The grid replaces the built-in attribute list, in this order.
 */
export interface RoleSheetAttr {
  /** Label (rich text). An empty label with `wide` makes a spacer row. */
  label: string;
  /** CSS color of the label. */
  labelColor?: string;
  /** Value (rich text), e.g. `120/300` or `<color=#d22>1199</color>`. */
  value?: string | number;
  /** Small text after the value, e.g. the equipment bonus `+120` (rich text). */
  suffix?: string;
  /** CSS color of the value. */
  color?: string;
  /** Tooltip. */
  hint?: string;
  /** Takes the whole row (section breaks, long values). */
  wide?: boolean;
  /** Number of grid columns this cell spans (when `wide` is not set). */
  colSpan?: number;
}

/**
 * A switchable column of the martial-arts list: `cells[skillId]` (rich text) is shown after the
 * skill level. With several views the list header gets a button cycling through them.
 */
export interface RoleSheetSkillView {
  id: string;
  /** Button / header label, e.g. 类型 / 威力. */
  label: string;
  cells: Record<string, string>;
}

export interface RoleSheetSkillStyle {
  /** Optional rich-text prefix badge(s) shown before the skill name (e.g. category & range). */
  prefix?: string;
  /** CSS color of the skill name. */
  nameColor?: string;
  /** CSS color of the skill level text. */
  levelColor?: string;
  /** Tooltip. */
  hint?: string;
}

export interface RoleSheetItemStyle {
  /** Optional replacement label for the row (e.g. a custom resource name replacing 体力). */
  label?: string;
  /** CSS color of the label. */
  labelColor?: string;
  /** CSS color of the value. */
  valueColor?: string;
  /** Tooltip. */
  hint?: string;
}

/** Shape shared by the party sheet and the battle inspect panel. */
export interface RoleSheetExtra {
  /** Replaces the built-in attribute grid. */
  attrs?: RoleSheetAttr[];
  /** Heading of the attribute grid (default 人物属性). */
  attrsTitle?: string;
  /** Columns of the attribute grid (cells fill row by row; default: the panel's own layout). */
  attrColumns?: number;
  /** Optional per-row column counts for `attrs`, e.g. `[3, 5, 5, 5]`; overflow rows fall back to `attrColumns` or the last entry. */
  attrRowColumns?: number[];
  /** Switchable per-skill columns of the martial-arts list. */
  skillViews?: RoleSheetSkillView[];
  /** Extra pages next to the martial-arts list. */
  tabs?: RolePanelExtraTab[];
  maxSkillCount?: number;
  /** Fixed note after each skill name, by skill id. */
  skillNotes?: Record<string, string>;
  /** Per-skill text colors and tooltips, by skill id. */
  skillStyles?: Record<string, RoleSheetSkillStyle>;
  /** CSS color of the martial-arts heading / tab label. */
  skillsTitleColor?: string;
  /** Tooltip on the martial-arts heading / tab label. */
  skillsTitleHint?: string;
}

/** `ui.getBattleInspectExtra`: the unit sheet in the battle inspect panel. */
export interface BattleInspectExtraData extends RoleSheetExtra {
  /** Show the unit's martial arts (default true). */
  showSkills?: boolean;
  /** Show the unit's read-only equipped weapon / armor / manual strip (default true). */
  showEquipment?: boolean;
  /** Optional styles (including label override) for the HP / MP / Tili vitals rows. */
  vitalsStyles?: Partial<Record<'hp' | 'mp' | 'tili', RoleSheetItemStyle>>;
  /** Optional styles for the weapon / armor / manual equipment slots. */
  equipSlotStyles?: Partial<Record<'weapon' | 'armor' | 'manual', RoleSheetItemStyle>>;
  /** Extra rich-text lines under the vitals. */
  lines?: string[];
  /** Buttons called with `[unitId]`. */
  actions?: RolePanelExtraAction[];
}

/** A chip under the party-sheet attributes (bonds, factions, specialties). */
export interface RolePanelExtraTag {
  label: string;
  /** CSS color of the chip text. */
  color?: string;
  /** Tooltip. */
  hint?: string;
  /** Custom API called with `[characterId, tagId]` when the chip is clicked. */
  actionApi?: string;
  id?: string;
}

export interface RolePanelExtraData extends RoleSheetExtra {
  /** Title / epithet shown after the name (rich text: `<color=#7c5>茶恩寺传人</color>`). */
  title?: string;
  /** CSS color of the role's name in the sheet header. */
  nameColor?: string;
  /** CSS color of the inner-power type badge (`阴性/阳性/调和内力`). */
  mpTypeColor?: string;
  /** Tooltip on the inner-power type badge. */
  mpTypeHint?: string;
  /** Optional styles for the HP / MP / Tili vitals rows. */
  vitalsStyles?: Partial<Record<'hp' | 'mp' | 'tili', RoleSheetItemStyle>>;
  /** Optional styles for the weapon / armor / manual equipment slots. */
  equipSlotStyles?: Partial<Record<'weapon' | 'armor' | 'manual', RoleSheetItemStyle>>;
  /** Chips shown under the attributes. */
  tags?: RolePanelExtraTag[];
  extraLines?: string[];
  tabs?: RolePanelExtraTab[];
  /** Buttons called with `[characterId]`. */
  actions?: RolePanelExtraAction[];
  maxSkillCount?: number;
  skillNotes?: Record<string, string>;
}

export interface BattleHudExtraBadge {
  label: string;
  value: string;
  color?: string;
}

/**
 * Built-in battle commands a MOD can hide or disable for the active unit
 * (`ui.getBattleHudExtra` → `hiddenActions` / `disabledActions`). `attack` covers every martial art,
 * `item` the bag (consumables and hidden weapons), `anqi` hidden weapons only.
 */
export type BattleActionKind =
  | 'move'
  | 'attack'
  | 'item'
  | 'anqi'
  | 'heal'
  | 'depoison'
  | 'use_poison'
  | 'rest'
  | 'wait';

/** Extra button in the battle command bar; `actionApi` is called with `[activeUnitId]`. */
export interface BattleHudExtraAction {
  id: string;
  label: string;
  actionApi: string;
  disabled?: boolean;
  /** Tooltip text. */
  hint?: string;
}

export interface BattleHudExtraData {
  /** Heading in the top-left corner (e.g. the battlefield name). Rich text. */
  title?: string;
  /** CSS color of a unit's name in the actor panel, inspect panel and hit forecast, by `unitId`. */
  unitNameColors?: Record<string, string>;
  /** Extra rich-text lines under a unit's vitals (actor and inspect panels), by `unitId`. */
  unitLines?: Record<string, string[]>;
  /** Per-unit styles (including label override) for the HP / MP / Tili vitals rows, by `unitId`. */
  unitVitalsStyles?: Record<string, Partial<Record<'hp' | 'mp' | 'tili', RoleSheetItemStyle>>>;
  badges?: BattleHudExtraBadge[];
  /** Extra status tags of a unit (rich text), by `unitId`. */
  unitBadges?: Record<string, string[]>;
  activeHurtText?: string;
  hpColor?: string;
  /** Extra command buttons for the active unit. */
  actions?: BattleHudExtraAction[];
  /** Built-in commands not shown for the active unit; the engine also refuses them (AI included). */
  hiddenActions?: BattleActionKind[];
  /** Built-in commands shown greyed out for the active unit; the engine also refuses them. */
  disabledActions?: BattleActionKind[];
}

/** Party-select screen rules (`battle.getPartySelectConfig`). */
export interface BattlePartySelectConfig {
  /** Screen title (default 选择出战人员). */
  title?: string;
  /** Members ticked when the screen opens (required members are always ticked). */
  preselect?: string[];
  /** Members that cannot be picked, with the reason shown on their card. */
  locked?: Array<{ characterId: string; reason?: string }>;
  /** Hide the 全选 button. */
  hideSelectAll?: boolean;
  /**
   * Replaces the cancel button: label + custom API called with `[battleId, selectedIds]`.
   * The API returns the new selection (`string[]`); the screen stays open.
   */
  cancelLabel?: string;
  cancelApi?: string;
  /**
   * The party leader (the protagonist, or the first member) is not forced into the battle when the
   * battle names no `teamMates`; the player picks freely (at least `minSelected`).
   */
  leaderOptional?: boolean;
  /** Fewest members the player must pick before 确认出战 is enabled (default 1). */
  minSelected?: number;
  /** Battle units (and `battle.onPartySelected` → `selected`) follow the order members were ticked. */
  keepSelectionOrder?: boolean;
  /**
   * After confirming, the party is reordered: the picked members first in the order they were
   * ticked, then everyone else (V1 `ReSortTeam`); the order is saved with the game.
   */
  reorderParty?: boolean;
}

/** A unit added to the player side when a battle starts (`battle.onPartySelected` → `extraUnits`). */
export interface BattleExtraUnitSpec extends Omit<SpawnBattleUnitOptions, 'nearUnitId'> {
  /** Stand next to this party member (by `characterId`). */
  nearCharacterId?: string;
  /** `'ai'` puts the unit under AI control (`engine.forceAI` tag). */
  controlledBy?: 'player' | 'ai';
}

/**
 * Options of `sdk.battle.spawnUnit`. The new unit's role is built in this order: clone of
 * `cloneOfUnitId` (deep copy, skills included) or a fresh `characterId` → `attrScale` → `role`
 * override → `hpRatio`.
 */
export interface SpawnBattleUnitOptions {
  characterId?: string;
  /** Deep-copies the role of a unit on the field. */
  cloneOfUnitId?: string;
  /** Field overrides applied after scaling (numbers, skills, weaponId/armorId, mpType, name…). */
  role?: Partial<RoleInstance>;
  /**
   * A number scales maxHp / maxMp / attack / defence (hp / mp keep their ratio). An object scales
   * the named numeric role fields, e.g. `{ attack: 0.5, qinggong: 2 }`.
   */
  attrScale?: number | Partial<Record<keyof RoleInstance, number>>;
  team?: 'player' | 'enemy';
  col?: number;
  row?: number;
  /** Place on the nearest free cell around this unit (when `col`/`row` are not given). */
  nearUnitId?: string;
  /** hp = maxHp × ratio (0..1]. */
  hpRatio?: number;
  /** Exact unit id (ignored if already used). */
  unitId?: string;
  /** Prefix of the generated unit id (`<prefix>_<n>`). */
  unitIdPrefix?: string;
  name?: string;
  tags?: Record<string, unknown>;
  buffs?: Record<string, number>;
}

/** Result of `battle.calcSkillSupport` (friendly martial arts: heal / detox / buff). Deltas, all optional. */
export interface SkillSupportHookResult {
  hp?: number;
  mp?: number;
  hurt?: number;
  poison?: number;
  popupText?: string;
  popupTone?: CombatPopup['tone'];
  /** CSS colour of the popup, replacing the tone's own (e.g. critical hits). */
  popupColor?: string;
  /** Font scale of the popup (1 = normal damage number, 0.5..2.5). */
  popupScale?: number;
  extraPopups?: Array<{ col?: number; row?: number; unitId?: string; text: string; tone?: CombatPopup['tone']; color?: string; scale?: number }>;
  logs?: string[];
}

/** Result of `battle.calcConsumableEffect` (in-battle consumable item use on an ally or self). Deltas, all optional. */
export interface ConsumableEffectHookResult {
  hp?: number;
  maxHp?: number;
  mp?: number;
  maxMp?: number;
  tili?: number;
  hurt?: number;
  poison?: number;
  extraPopups?: Array<{ col?: number; row?: number; unitId?: string; text: string; tone?: CombatPopup['tone']; color?: string; scale?: number }>;
  logs?: string[];
}

export interface MainHudExtraButton {
  id: string;
  label: string;
  actionApi: string;
}

/** One line of the exploration HUD corner (`MainHudExtraData.lines`). */
export interface MainHudExtraLine {
  /** Rich text: `<color=orange>群侠</color> 冬三月十五`. */
  text: string;
  /** CSS color for the whole line. */
  color?: string;
  /** Tooltip. */
  hint?: string;
  /** Custom API called with `[]` when the line is clicked. */
  actionApi?: string;
}

/** A party card in the exploration HUD strip (`MainHudExtraData.partyCards`). */
export interface MainHudPartyCard {
  characterId: string;
  /** Name override (default: the role's name). */
  name?: string;
  nameColor?: string;
  /** Small rich-text suffix shown after the name (e.g. `Lv.103`). */
  nameSuffix?: string;
  /** Short rich-text caption shown under the portrait (e.g. `复原85%`). */
  portraitCaption?: string;
  /** Short rich-text lines under the name (power, vitals...). */
  lines?: string[];
  /** Custom API called with `[characterId]` on click (default: opens the party sheet). */
  actionApi?: string;
}

/** A clickable corner icon/image widget on the exploration HUD (`MainHudExtraData.cornerWidgets`). */
export interface MainHudCornerWidget {
  id: string;
  corner: 'bottom-left' | 'bottom-right' | 'top-right';
  /** MOD image (`assets/...`, `pack://...`) or URL. */
  image?: string;
  /** Optional short label rendered below or instead of the image. */
  label?: string;
  /** Optional small counter/badge overlaid at the corner of the icon. */
  badge?: string;
  /** Width in px (default 56). */
  width?: number;
  /** Height in px (default 56). */
  height?: number;
  /** Tooltip text. */
  hint?: string;
  /** Custom API called with `actionArgs` (default `[id]`) on click. */
  actionApi?: string;
  actionArgs?: unknown[];
}

/** One normalized marker inside `MainHudMinimapSpec.markers` (`x` and `y` in `0..1`). */
export interface MainHudMinimapMarker {
  /** Normalized horizontal coordinate (`0` = left edge, `1` = right edge). */
  x: number;
  /** Normalized vertical coordinate (`0` = top edge, `1` = bottom edge). */
  y: number;
  /** CSS dot color when `image` is omitted. */
  color?: string;
  /** Optional tooltip label. */
  label?: string;
  /** Optional marker icon (`assets/...`, `pack://...`, or URL). */
  image?: string;
  /** Optional clockwise rotation in degrees (e.g. player heading arrow). */
  rotY?: number;
}

/** Clickable minimap widget rendered in the bottom-right corner of the exploration HUD. */
export interface MainHudMinimapSpec {
  /** Minimap background image (`assets/...`, `pack://...`, or URL). */
  image: string;
  /** Width in px (default 96). */
  width?: number;
  /** Height in px (default 96). */
  height?: number;
  /** Optional caption shown at top/bottom edge. */
  title?: string;
  /** Optional badge counter (e.g. teleport ticket count). */
  badge?: string;
  /** Tooltip text. */
  hint?: string;
  /** Normalized markers rendered on top of the minimap. */
  markers?: MainHudMinimapMarker[];
  /** Custom API called with `actionArgs` (default `[]`) when clicked. */
  actionApi?: string;
  actionArgs?: unknown[];
}

export interface MainHudExtraData {
  statusText?: string;
  difficultyBadge?: string;
  quickButtons?: MainHudExtraButton[];
  /** Extra lines in the HUD corner, after `difficultyBadge` / `statusText`. */
  lines?: Array<string | MainHudExtraLine>;
  /** Party strip along the bottom of the exploration screen. */
  partyCards?: MainHudPartyCard[];
  /** Clickable custom icon/image widgets placed in screen corners. */
  cornerWidgets?: MainHudCornerWidget[];
  /** Clickable minimap widget rendered in the bottom-right corner. */
  minimap?: MainHudMinimapSpec | null;
  /** CSS color of the leader's name in the HUD header. */
  leaderNameColor?: string;
  /**
   * Re-query the hook every N ms (min 250) while exploring, for clocks and timers. Without it the
   * HUD refreshes only when game state changes.
   */
  refreshMs?: number;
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

/** Extra title-screen menu button (`ui.getTitleButtons`). */
export interface TitleMenuButton {
  id: string;
  label: string;
  /** Custom API called with `[id]` (it may call `sdk.game.startNewGame`). */
  actionApi?: string;
  /** Starts the new-game flow (naming → roll) with these params instead of calling an API. */
  newGameParams?: Record<string, unknown>;
  /** Where to render the button relative to the built-in new-game button (default `'afterNewGame'`). */
  placement?: 'beforeNewGame' | 'afterNewGame';
  disabled?: boolean;
  /** Small note under the label. */
  hint?: string;
}

/** Result of `game.beforeNewGame`: veto, confirm or rewrite the new game's params. */
export interface BeforeNewGameResult {
  /** Use the MOD's protagonist definition directly, without naming and random stat rolls. */
  skipSetup?: boolean;
  /** `false` cancels the new game (shows `reason` as a toast). */
  allow?: boolean;
  reason?: string;
  /** When set, the engine asks the player to confirm with this text first. */
  confirmText?: string;
  /** Replaces the params handed to `rpg.onRollProtagonist` and `game.onNewGame`. */
  params?: Record<string, unknown>;
}

/** Extra content for the protagonist roll panel (`ui.getRollPanelExtra`). */
export interface RollPanelExtraData {
  /** Replaces the panel heading. */
  title?: string;
  /** `RoleInstance` keys to show, in order (replaces the default 12 attributes). */
  attrOrder?: string[];
  /** Labels for keys in `attrOrder` (built-in keys already have one). */
  attrLabels?: Record<string, string>;
  /** Meter maximum per key (default: built-in value or 100). */
  attrMax?: Record<string, number>;
  /** Lines shown under the attributes (supports MOD i18n keys). */
  extraLines?: string[];
  /** Hide the reroll button. */
  hideReroll?: boolean;
}

/** Options for `sdk.game.startNewGame` and `TitleMenuButton.newGameParams`. */
export interface StartNewGameOptions {
  /** Free-form data handed to `game.beforeNewGame`, `rpg.onRollProtagonist` and `game.onNewGame`. */
  params?: Record<string, unknown>;
}

export type ModSettingValue = string | number | boolean;

/** A MOD-defined entry on the game settings screen (`ui.getSettingsExtra`). */
export interface ModSettingEntry {
  id: string;
  label: string;
  type: 'toggle' | 'select' | 'action';
  /** Choices for `select`. */
  options?: Array<{ value: ModSettingValue; label: string }>;
  /** Value used until the player changes it. */
  default?: ModSettingValue;
  /** Note shown under the row. */
  hint?: string;
  /** Custom API invoked when `type === 'action'`. */
  actionApi?: string;
  /** Arguments forwarded to `actionApi`. */
  actionArgs?: unknown[];
  /** Button label when `type === 'action'` (defaults to `label`). */
  actionLabel?: string;
  /** When true, the setting controls are disabled (e.g. optional pack not yet imported). */
  disabled?: boolean;
  /** Short status badge displayed beside the row label. */
  badge?: string;
}

/** Where a MOD hotkey works: exploration, tactical battle, the party sheet, the bag, or all of them. */
export type ModHotkeyContext = 'world' | 'battle' | 'rolePanel' | 'bag' | 'any';

/** A MOD keyboard shortcut (`sdk.ui.registerHotkey`); players may rebind it in the settings. */
export interface ModHotkeySpec {
  id: string;
  /** Default key, `KeyboardEvent.key` (case-insensitive): `'x'`, `'F2'`, `'Space'`. */
  key: string;
  context?: ModHotkeyContext | ModHotkeyContext[];
  /** Custom API called with `actionArgs` or `[id]`. */
  actionApi: string;
  actionArgs?: unknown[];
  /** Name shown in the key settings (supports MOD i18n keys; default: `id`). */
  label?: string;
}

/** How `playVideo` ended. `'error'`: missing file, unsupported format or no video layer. */
export type ModVideoOutcome = 'ended' | 'skipped' | 'error';

export interface ModVideoOptions {
  /** Esc / Space / Enter / click skip the video (default `true`). */
  skippable?: boolean;
  /** Pause the background music while playing (default `true`). */
  muteBgm?: boolean;
  /** Volume `0..1` (default: the music volume). Automated runs are always muted. */
  volume?: number;
  /** How the video fills the screen (default `'contain'`). */
  fit?: 'contain' | 'cover';
  /** Milliseconds after playback starts during which skip keys/clicks are ignored (default `2000`; `0` disables). */
  skipLockMs?: number;
}

/** `sdk.net.request` input (see `src/core/runtime/modNet.ts`). */
export interface ModNetRequest {
  url: string;
  method?: 'GET' | 'POST';
  /** Appended to the URL as `?k=v&...` (values URI-encoded). */
  query?: Record<string, string | number | boolean | null | undefined>;
  /** POST body: a string is sent as is, an object as JSON. */
  body?: string | Record<string, unknown> | unknown[];
  /** Only `content-type` and `accept` are forwarded. */
  headers?: Record<string, string>;
  /** Default 15000, clamped to 1000..60000. */
  timeoutMs?: number;
}

export type ModNetErrorKind = 'not-allowed' | 'bad-request' | 'timeout' | 'network';

export interface ModNetResponse {
  ok: boolean;
  status: number;
  text: string;
  /** Set when no HTTP response was received (`status` is 0). */
  error?: ModNetErrorKind;
  /** The final URL (with `query`). */
  url: string;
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
  /**
   * Hold button: called with `[id, 'down']` when pressed and `[id, 'up']` when released
   * (instead of `actionApi` on click). `actionApi` may be `''` for hold-only buttons.
   */
  holdApi?: string;
}

/** Key handled while a custom panel is open (`CustomPanelSpec.keyBindings`). */
export interface CustomPanelKeyBinding {
  /** `KeyboardEvent.key`, case-insensitive: `'a'`, `'ArrowLeft'`, `'Space'`, `'Enter'`. */
  key: string;
  actionApi: string;
  /** Fire on key down (default, no auto-repeat) or key up. */
  on?: 'down' | 'up';
  /** Arguments instead of the default `[panelId, key, 'down' | 'up']`. */
  actionArgs?: unknown[];
}

export interface CustomPanelBackground {
  /** MOD image (`assets/ui/...`) or URL drawn behind the panel content. */
  image: string;
  fit?: 'cover' | 'contain' | 'fill';
  /** `0..1`, default `1`. */
  opacity?: number;
}

/** One cell of a `grid` widget (cells are row-major: index = row * cols + col). */
export interface CustomPanelGridCell {
  text?: string;
  /** MOD image (`assets/ui/...`) or URL. */
  image?: string;
  /** Text color. */
  color?: string;
  /** Cell background color. */
  background?: string;
  disabled?: boolean;
  /** Highlighted (selected) cell. */
  active?: boolean;
  tooltip?: string;
}

/** Freely placed item of a `layer` widget; `x`, `y`, `w`, `h` are percents of the layer box. */
export interface CustomPanelLayerItem {
  id?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  image?: string;
  text?: string;
  color?: string;
  background?: string;
  /** Font size in px. */
  fontSize?: number;
  /** Rotation in degrees. */
  rotate?: number;
  /** `0..1`. */
  opacity?: number;
  z?: number;
  /** Clicking calls this API with `actionArgs` or `[panelId, id]`. */
  actionApi?: string;
  actionArgs?: unknown[];
  disabled?: boolean;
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
  /** Selection stamp and button label. Defaults to the original destiny draw text. */
  selectedLabel?: string;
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
      /** Animate value changes over this many ms (realtime bars). */
      animateMs?: number;
    }
  | {
      kind: 'text';
      lines: string[];
      /** Fixed height in px: the lines scroll inside this box instead of stretching the panel. */
      height?: number;
      /** With `height`: open (and stay, as lines are added) scrolled to the newest line at the bottom. */
      stickToBottom?: boolean;
    }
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
  | {
      /** Multi-column vertical button lists on a single page (e.g. categorized fast-travel boards). */
      kind: 'columns';
      groups: Array<{
        id?: string;
        title?: string;
        items: CustomPanelAction[];
      }>;
    }
  | { kind: 'divider'; label?: string }
  | {
      /** Board / tile grid (chess, matching games). Clicking a cell calls `cellApi` with `[panelId, row, col]`. */
      kind: 'grid';
      rows: number;
      cols: number;
      cells: CustomPanelGridCell[];
      cellApi?: string;
      /** Cell edge in px (default: fit the panel width, max 72). */
      cellSize?: number;
      /** Gap between cells in px (default 4). */
      gap?: number;
    }
  | {
      /** Absolutely positioned items over an optional background (mini-games, maps). */
      kind: 'layer';
      /** Height in px (default 320) unless `aspectRatio` (width / height) is given. */
      height?: number;
      aspectRatio?: number;
      /** MOD image or URL behind the items. */
      background?: string;
      items: CustomPanelLayerItem[];
    }
  | {
      kind: 'image';
      /** MOD-local `assets/...`, optional media pack `pack://<packId>/<relPath>`, or URL. */
      src: string;
      alt?: string;
      caption?: string;
      /** Max image height in CSS pixels (default 440), `'auto'` to fill available viewport height, or `'none'` for 100% natural height. */
      maxHeight?: number | 'auto' | 'none';
      /** Initial image sizing mode: `'fit'` (scale to stage, default) or `'actual'` (100% natural pixel size with scroll). */
      sizing?: 'fit' | 'actual';
      fit?: 'contain' | 'cover';
      /** Allow click-to-zoom fullscreen lightbox preview (default `true`). */
      zoomable?: boolean;
      /** Optional companion commentary heading displayed alongside the image. */
      sideTitle?: string;
      /** Optional companion commentary lines (supports `<color=#...>` rich text). */
      sideLines?: string[];
    };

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
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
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
  /** Esc closes the panel (default: same as `closable`). `false` keeps Esc for `keyBindings`. */
  closeOnEsc?: boolean;
  /**
   * Realtime panels: while open, the engine calls `onTickApi` with `[panelId, elapsedMs]` every
   * `tickMs` (min 50) and redraws the panel. A slow tick skips beats instead of piling up.
   */
  tickMs?: number;
  onTickApi?: string;
  /** Keys handled while this panel is open (before the engine's own navigation keys). */
  keyBindings?: CustomPanelKeyBinding[];
  /** Image behind the panel content. */
  background?: CustomPanelBackground;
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
  /** CSS colour of the popup, replacing the tone's own (e.g. critical hits). */
  popupColor?: string;
  /** Font scale of the popup (1 = normal damage number, 0.5..2.5). */
  popupScale?: number;
  dodged?: boolean;
  immune?: boolean;
  reflectDamage?: number;
  lifestealHp?: number;
  extraPopups?: Array<{ col?: number; row?: number; unitId?: string; text: string; tone?: CombatPopup['tone']; color?: string; scale?: number }>;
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

/** `BattleUnit.tags` key: while truthy, the AI plays this unit's turns even on the player side (fear, charm, summons). */
export const ENGINE_FORCE_AI_TAG = 'engine.forceAI';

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

/** `sdk.state.teleport` options. */
export interface ModTeleportOptions {
  /**
   * Named arrival point: the id / label / nodePath of a portal (in any scene) that leads into the
   * target scene and has a `targetSpawn`, else the id / name of a trigger, NPC or prop in it.
   */
  spawn?: string;
  /** Exact position in the target scene (`y` / `rotY` default to the scene spawn's). */
  pos?: { x: number; z: number; y?: number; rotY?: number };
  /** Reported to `game.onBeforeTeleport` (default `mod`). */
  source?: 'mod' | 'debug' | 'story';
}

/** `sdk.ui.openBag` options. */
/** The world-map boat (glTF coordinates of the world-map scene). */
export interface ModWorldBoatState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Whether the party is aboard. */
  onBoat: boolean;
  areaMask: number;
}

/** Options of `sdk.ui.runEvent`. */
export interface ModRunEventOptions {
  /** Item id exposed to the event as the item being used (`ctx.currentUseItemId`). */
  useItemId?: string;
}

export interface ModOpenBagOptions {
  tab?: 'all' | 'quest' | 'consumable' | 'equip' | 'manual' | 'hidden';
  /** Sub-tab id from `ui.getBagTabs`. */
  subTab?: string;
  /** Item to select. */
  itemId?: string;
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
  teleport?: (sceneId: string, opts?: ModTeleportOptions) => void;
  getPlayerPos?: () => { x: number; y: number; z: number; rotY: number } | null;
  getWorldBoat?: () => ModWorldBoatState | null;
  setWorldBoat?: (patch: Partial<ModWorldBoatState> | null) => void;
  setPartyOrder?: (ids: string[]) => boolean;
  setSceneObjectVisible?: (objPath: string, visible: boolean, sceneId?: string) => void;
  startNpcBehavior?: (npcId: string) => void;
  stopNpcBehavior?: (npcId: string) => void;
  moveNpcTo?: (
    npcId: string,
    pos: { x: number; y: number; z: number },
    opts?: { rotY?: number; speed?: number; moveAnimation?: string; arriveAnimation?: string }
  ) => void;

  // Battle runtime helpers (live battle state when in combat)
  isInBattle?: () => boolean;
  isAutoBattle?: () => boolean;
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
  /** Edits a copy of one unit of the live battle and stores it; returns `edit`'s result. */
  editBattleUnit?: <T>(unitId: string, edit: (unit: BattleUnit) => T) => T | undefined;
  getUnitTag?: (unitId: string, key: string) => unknown;
  setUnitTag?: (unitId: string, key: string, val: unknown) => void;
  queueExtraTurn?: (unitId: string) => boolean;
  spawnBattleUnit?: (opts: SpawnBattleUnitOptions) => BattleUnit | null;
  setUnitTeam?: (unitId: string, team: 'player' | 'enemy') => boolean;
  /** Battle speed scale (0.5–4), a player setting kept outside saves. */
  getBattleSpeed?: () => number;
  setBattleSpeed?: (scale: number) => void;
  /** Speeds the HUD speed button cycles through (`null` = engine default). */
  setBattleSpeedSteps?: (steps: number[] | null) => void;
  addBattlePopup?: (
    col: number,
    row: number,
    text: string,
    tone?: CombatPopup['tone']
  ) => void;
  addBattleLog?: (text: string) => void;
  setBattleAmbientVfx?: (ids: string[]) => void;
  updateBattleUnit?: (unitId: string, patch: BattleUnitPatch) => boolean;
  /** Skill / hit-cell VFX on or off for this MOD (damage popups always stay). */
  setBattleVfxEnabled?: (enabled: boolean) => void;
  isBattleVfxEnabled?: () => boolean;
  /** Opens (or with `null` closes) the battle inspect panel on a unit; false outside battle. */
  inspectBattleUnit?: (unitId: string | null) => boolean;

  // Media, title flow (`jyx3.media.*`, `jyx3.game.*`)
  playVideo?: (path: string, opts?: ModVideoOptions) => Promise<ModVideoOutcome>;
  /** Starts the new-game flow from the title screen; `false` when not on the title screen. */
  startNewGame?: (opts?: StartNewGameOptions) => boolean;
  getSaveSlotIds?: () => string[];
  getLaunchInfo?: () => import('../../sdk').ModLaunchInfo;
  /** Runtime exploration-scene weather (already sanitized), `null` clears. */
  setSceneWeather?: (weather: Record<string, unknown> | null) => void;
  getSceneWeather?: () => Record<string, unknown> | null;

  // Cross-save MOD persistent storage (NG+ / 周目 / global unlocks)
  storageGet?: (key: string) => unknown;
  storageSet?: (key: string, value: unknown) => void;
  storageRemove?: (key: string) => void;
  storageKeys?: () => string[];
  storageClear?: () => void;

  // Declarative custom MOD UI panels (`jyx3.ui.*`)
  /** Returns a promise settling with the panel's close result (when the host supports it). */
  openCustomPanel?: (panelId: string, params?: Record<string, unknown>) => void | Promise<unknown>;
  closeCustomPanel?: (panelId?: string, result?: unknown) => void;
  refreshCustomPanel?: () => void;
  getOpenCustomPanelId?: () => string | null;
  /** Opens a shop by id (may be virtual, see `ui.getShopConfig`); resolves when it closes. */
  openShop?: (shopId: string) => Promise<void>;
  /** Opens the bag on a tab / sub-tab. */
  openBag?: (opts?: ModOpenBagOptions) => void;
  /** Copies text to the system clipboard. */
  copyText?: (text: string) => Promise<boolean>;
  /** Opens an allowlisted `http://` / `https://` URL in the OS browser. */
  openExternalUrl?: (url: string) => Promise<boolean>;
  /** `fetch` used by `sdk.net.request` (tests inject a fake; default: the global `fetch`). */
  netFetch?: typeof fetch;
  /** Native Steamworks lobby transport. Absent in Web and non-Steam runtimes. */
  steamLobbyTransport?: {
    available: () => boolean;
    request: (path: string, method: 'GET' | 'POST', body?: unknown) => Promise<unknown | null>;
  };
  /** Runs a story event (trigger ref) with a full story context; `false` when another event is running. */
  runEvent?: (eventId: string, opts?: ModRunEventOptions) => Promise<boolean>;

  // Audio playback (`jyx3.audio.*`)
  playAudioClip?: (path: string, opts?: ModAudioClipOptions) => void;
  playAudioSfx?: (kind: string) => void;
  playAudioWave?: (waveId: number) => void;
  playAudioBgm?: (track: string) => void;
  playAudioSynth?: (steps: ModAudioSynthStep[], volume?: number) => void;
  playAudioVoice?: (path: string, opts?: { volume?: number }) => void;
  stopAudioVoice?: () => void;
  playAudioAmbient?: (path: string, opts?: { channel?: string; volume?: number; loop?: boolean }) => void;
  stopAudioAmbient?: (channel?: string) => void;

  // Optional external media packs (`jyx3.mediaPacks.*`)
  mediaPackList?: () => Promise<import('../../platform/mediaPacks').ModMediaPackInfo[]>;
  mediaPackHas?: (packId: string) => Promise<boolean>;
  mediaPackListFiles?: (packId: string) => Promise<string[]>;
  mediaPackImport?: (
    packId: string,
    opts?: { mode?: 'zip' | 'folder'; label?: string }
  ) => Promise<import('../../platform/mediaPacks').ModMediaPackImportResult>;
  mediaPackRemove?: (packId: string) => Promise<boolean>;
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
