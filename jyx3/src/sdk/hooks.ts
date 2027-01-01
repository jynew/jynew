import type {
  BattleDef,
  BattleExtraUnitSpec,
  BuffDef,
  BuffStatTotals,
  BuffTickOutcome,
  BattleHudExtraData,
  BattleInspectExtraData,
  BattlePartySelectConfig,
  BattleState,
  BattleUnit,
  CharacterDef,
  CombatPopup,
  ConsumableEffectHookResult,
  CustomPanelSpec,
  DamageHookResult,
  GridCoord,
  InventoryEntry,
  ItemDef,
  LoadingScreenConfig,
  LoadingScreenContext,
  MainHudExtraData,
  RoleInstance,
  RolePanelExtraData,
  ShopConfigExtension,
  ShopDef,
  SkillDef,
  SkillSupportHookResult,
  VersionBannerExtension,
  BeforeNewGameResult,
  ModSettingEntry,
  ModSettingValue,
  RollPanelExtraData,
  TitleMenuButton,
} from './types';

export interface HookEntry<TCtx, TRes> {
  ctx: TCtx;
  res: TRes;
}

/**
 * Strongly-typed map of all official JYX3 Core Hooks (`hookName -> { ctx, res }`),
 * matching `CORE_HOOK_SPECS` 1:1.
 * Powers both TypeScript MOD authoring (`sdk.hook('battle.calcSkillDamage', (ctx, next) => ...)`)
 * and automatic `jyx3.d.ts` generation for Monaco IntelliSense & CLI typechecking.
 */
/** Change a heal / detox / poison action makes (see `battle.calcSupportEffect`). */
export interface SupportEffect {
  hp: number;
  hurt: number;
  poison: number;
  mp: number;
  /** Stamina the caster spends (≥ 0). */
  tili: number;
}

/** Where a scene change comes from (`game.onBeforeTeleport` ctx `source`). */
export type TeleportSource = 'portal' | 'mod' | 'debug' | 'story';

/** The save being written, as `game.formatSaveSummary` sees it. */
export interface SaveSummaryInput {
  slotId: string;
  sceneId: string;
  sceneName: string;
  silver: number;
  party: RoleInstance[];
  flags: Record<string, unknown>;
  modData?: Record<string, unknown>;
}

/** Result of `ui.getBagTabs`. */
export interface BagTabsExtension {
  subTabs?: Array<{ id: string; label: string }>;
  /** Sub-tab selected when none is picked yet. */
  activeSubTab?: string;
  /** Item pre-selected when the bag opens (e.g. the last used one); ignored if not listed. */
  selectItemId?: string;
  /**
   * New names for the bag's top-level tabs (`all`, `quest`, `consumable`, `equip`, `manual`,
   * `hidden`), e.g. `{ quest: '收集品' }`. Shown through `tMod`, so a MOD locale may translate them.
   */
  tabLabels?: Partial<Record<'all' | 'quest' | 'consumable' | 'equip' | 'manual' | 'hidden', string>>;
}

export interface CoreHookMap {
  // ---- RPG ----
  'rpg.getLevelUpExp': HookEntry<{ level: number; role?: RoleInstance }, number>;
  /** Cultivation EXP required for the next step of a manual (`Inventory`, `BattleHUD`, and `applyExpAndLevelUp`). */
  'rpg.getManualStepExp': HookEntry<{ role: RoleInstance; manual: ItemDef }, number>;
  'rpg.getMaxLevel': HookEntry<{ role: RoleInstance }, number>;
  /** A role's own stamina cap (体力上限); default `rules.attrCaps.tili`. Shown in every 体力 bar and caps stamina recovery. */
  'rpg.getMaxTili': HookEntry<{ role: RoleInstance }, number>;
  'rpg.canLevelUp': HookEntry<
    { role: RoleInstance; maxLevel: number; expNeeded: number },
    boolean
  >;
  'rpg.onLevelUp': HookEntry<
    { role: RoleInstance; expNeeded: number },
    { role: RoleInstance; logs?: string[] }
  >;
  'rpg.limitAttrs': HookEntry<{ role: RoleInstance; inParty: boolean }, RoleInstance>;
  'rpg.getEffectiveStats': HookEntry<
    { role: RoleInstance; weapon?: ItemDef; armor?: ItemDef },
    {
      attack: number;
      defence: number;
      qinggong: number;
      maxHp: number;
      maxMp: number;
      attackPoison: number;
      quanzhang?: number;
      yujian?: number;
      shuadao?: number;
      qimen?: number;
      anqi?: number;
      heal?: number;
      usePoison?: number;
      dePoison?: number;
      antiPoison?: number;
      wuxuechangshi?: number;
      pinde?: number;
    }
  >;
  'rpg.canUseItem': HookEntry<
    { role: RoleInstance; item: ItemDef },
    { ok: boolean; needsCastration?: boolean; reason?: string }
  >;
  'rpg.onUseItem': HookEntry<
    { role: RoleInstance; item: ItemDef; inBattle?: boolean },
    {
      ok: boolean;
      message: string;
      role: RoleInstance;
      consumed: boolean;
      afterScript?: string;
    }
  >;
  'rpg.onUnequipItem': HookEntry<{ role: RoleInstance; item: ItemDef }, void>;
  /**
   * Every time a role learns a skill or gains a skill level: cultivation manuals (`manual`),
   * story `learnMagic2` (`story`) and story `setOneMagic` (`setOneMagic`, with `setLevel` /
   * `slotIndex`). `next(ctx)` runs the default (new skill at level 1 or +1 level, capped at
   * `maxLevel`, at most `maxSkills` skills). `ok: false` vetoes it (`reason` is shown / logged).
   * `code` follows the classic `LearnMagic`: 0 ok, -1 bad id, -2 max level, -3 no free slot, -4 unknown skill.
   */
  'rpg.onLearnMagic': HookEntry<
    {
      role: RoleInstance;
      skillId: string;
      source: 'manual' | 'story' | 'setOneMagic';
      /** Current level of this skill on the role (0 when not learned yet). */
      currentLevel: number;
      /** `rules.maxSkillLevel`. */
      maxLevel: number;
      /** `rules.maxSkillCount`. */
      maxSkills: number;
      setLevel?: number;
      slotIndex?: number;
      /** Manual being studied (`source: 'manual'`). */
      itemId?: string;
    },
    { ok: boolean; role?: RoleInstance; code?: number; reason?: string; log?: string }
  >;
  /**
   * The bag's "use" on an item with `usableFromBag` (no role is picked). `next(ctx)` runs the
   * item's `useScript` (or refuses when it has none). `consumed` removes one; `afterScript`
   * (`events/<file>#<fn>`, `lua:<key>`, `api:<name>` called with `[itemId]`) runs afterwards.
   */
  'rpg.onUseItemNoTarget': HookEntry<
    { item: ItemDef; count: number; inBattle: false },
    { ok: boolean; consumed?: boolean; message?: string; afterScript?: string | number }
  >;
  /**
   * Whether a party member may leave from the team panel (before the confirm dialog and again in
   * the store). `hidden` hides the leave button; `reason` is shown when `allow` is false. With
   * `runApi` the engine skips its own flow (confirm + `leaveEventId` / removal) and calls that
   * API with `[characterId]` so the MOD runs the leave itself.
   */
  'rpg.canLeaveParty': HookEntry<
    { role: RoleInstance; roleIndex: number; inBattle: boolean; sceneId: string; isWorldMap: boolean },
    { allow: boolean; hidden?: boolean; reason?: string; runApi?: string }
  >;
  'rpg.onCraftItem': HookEntry<
    { role: RoleInstance; manual: ItemDef; inventory: InventoryEntry[] },
    {
      role: RoleInstance;
      craftedItems: Array<{ itemId: string; count: number; costItemId?: string; costCount?: number }>;
      logs: string[];
    }
  >;
  'rpg.onRollProtagonist': HookEntry<
    {
      role: RoleInstance;
      charDef: CharacterDef;
      customName?: string;
      useJyx2Bounds: boolean;
      /** New-game params (`sdk.game.startNewGame({ params })`, title buttons); `{}` by default. */
      params?: Record<string, unknown>;
      /** True when the player triggered the classic `baberuth` cheat code during stat rolling. */
      cheating?: boolean;
    },
    RoleInstance
  >;
  'rpg.getMovePoints': HookEntry<{ role: RoleInstance; unit?: BattleUnit }, number>;
  'rpg.getActionRange': HookEntry<
    { mode: 'heal' | 'depoison' | 'use_poison' | 'anqi'; ability: number; unit?: BattleUnit },
    number
  >;
  'rpg.onRestParty': HookEntry<
    { party: RoleInstance[]; mode: 'rest' | 'restFight' | 'restTeam' },
    RoleInstance[]
  >;

  // ---- Battle ----
  'battle.onInit': HookEntry<{ state: BattleState; battleDef: BattleDef }, BattleState>;
  'battle.sortTurnOrder': HookEntry<{ units: BattleUnit[]; round: number }, string[]>;
  'battle.onTurnStart': HookEntry<
    { state: BattleState; unit: BattleUnit },
    {
      state?: BattleState;
      skipTurn?: boolean;
      skipText?: string;
      popups?: CombatPopup[];
      logs?: string[];
    }
  >;
  /**
   * One declared buff ticks on its bearer's turn (`BuffDef.tickOn`). `result` is the engine's outcome
   * (HP / MP / poison deltas, stacks and turns left); return it changed to alter or cancel the tick.
   */
  'battle.onBuffTick': HookEntry<
    {
      state: BattleState;
      unit: BattleUnit;
      buffId: string;
      def: BuffDef;
      phase: 'turnStart' | 'turnEnd';
      stacks: number;
      turns?: number;
      result: BuffTickOutcome;
    },
    Partial<Omit<BuffTickOutcome, 'turns'>> & { turns?: number | null }
  >;
  /** A unit's buff totals (attack, defence, qinggong, move points, damage dealt / taken %), summed from `BuffDef.perStack`. */
  'battle.getBuffStats': HookEntry<{ unit: BattleUnit; stats: BuffStatTotals }, Partial<BuffStatTotals>>;
  'battle.onTurnEnd': HookEntry<
    { state: BattleState; unit: BattleUnit; wasWaiting: boolean },
    {
      state?: BattleState;
      extraTurnUnitId?: string;
      popups?: CombatPopup[];
      logs?: string[];
    }
  >;
  'battle.getUsableSkills': HookEntry<
    { unit: BattleUnit; skills: RoleInstance['skills'] },
    RoleInstance['skills']
  >;
  'battle.getExtraAttack': HookEntry<
    { caster: BattleUnit; skill: SkillDef; weapon?: ItemDef; armor?: ItemDef },
    number
  >;
  'battle.getSkillCoverCells': HookEntry<
    {
      casterPos: GridCoord;
      targetPos: GridCoord;
      skill: SkillDef;
      skillLevel: number;
      cells: GridCoord[];
    },
    GridCoord[]
  >;
  'battle.beforeSkillCast': HookEntry<
    { state: BattleState; unit: BattleUnit; skillId: string; targetPos: GridCoord; isExtraCast: boolean },
    { skillId?: string; targetPos?: GridCoord; cancel?: boolean; reason?: string }
  >;
  /**
   * Damage of a martial art on one enemy. `branch: 'damage'` is a normal hit; `'drainMp'` is a
   * 吸内 skill (`damageType` 1): `baseDamage` is the MP drained and `next(ctx)` returns the default
   * `targetMpDelta` / `casterMpDelta` / `casterMaxMpDelta` (any `damage` > 0 also takes HP).
   * With `isEstimate: true` (damage preview, AI) the caster / target / state are copies: change nothing.
   */
  'battle.calcSkillDamage': HookEntry<
    {
      caster: BattleUnit;
      target: BattleUnit;
      skill: SkillDef;
      /** Level the cast uses (lowered when MP runs short). */
      skillLevel: number;
      /** The learned level, before the MP-based lowering. */
      rawSkillLevel: number;
      /** Exp of this skill on the caster (0..99). */
      skillExp: number;
      baseDamage: number;
      branch: 'damage' | 'drainMp';
      casterPos: GridCoord;
      targetPos: GridCoord;
      /** The cell the skill was aimed at. */
      aimPos: GridCoord;
      /** Manhattan distance caster → target. */
      distance: number;
      extraAtk?: number;
      isExtraCast: boolean;
      isEstimate: boolean;
      state?: BattleState;
    },
    DamageHookResult
  >;
  /**
   * Friendly martial arts (heal / detox / buff skills, `damageType` 4 and other support skills) on
   * each ally in range. `base` is the engine's default change (`hp`, `mp`, `hurt`, `poison` deltas);
   * return the deltas to use instead (omitted keys keep the default) plus popups and logs.
   * Same delta keys as `battle.calcSupportEffect`, which covers the 医疗/解毒/用毒 commands
   * (no skill); this one covers support *martial arts* (skill, level, AoE, extra cast).
   */
  'battle.calcSkillSupport': HookEntry<
    {
      state: BattleState;
      caster: BattleUnit;
      target: BattleUnit;
      skill: SkillDef;
      skillLevel: number;
      rawSkillLevel: number;
      isExtraCast: boolean;
      isEstimate: boolean;
      base: { hp: number; mp: number; hurt: number; poison: number };
    },
    SkillSupportHookResult
  >;
  /**
   * A hidden weapon (`type: 'hidden_weapon'`) thrown at an enemy. `baseDamage` / `basePoison` are the
   * engine's defaults. Applied fields: `damage`, `dodged`/`immune`, `hurt` (default damage / 4),
   * `poison`, popup text / tone, `extraPopups`, `logs`, MP deltas, `reflectDamage`, `lifestealHp`.
   */
  'battle.calcItemDamage': HookEntry<
    {
      state: BattleState;
      caster: BattleUnit;
      target: BattleUnit;
      item: ItemDef;
      baseDamage: number;
      basePoison: number;
      casterPos: GridCoord;
      targetPos: GridCoord;
      distance: number;
      isEstimate: boolean;
    },
    DamageHookResult
  >;
  /**
   * In-battle consumable item (`type: 'consumable'`) used on an ally or self. `base` holds the
   * engine's computed deltas (`hp`, `maxHp`, `mp`, `maxMp`, `tili`, `hurt`, `poison`, where `hurt`
   * and `poison` are non-positive reductions). Return the deltas to use instead (omitted keys keep
   * the default), plus optional `extraPopups` and `logs`.
   */
  'battle.calcConsumableEffect': HookEntry<
    {
      state: BattleState;
      caster: BattleUnit;
      target: BattleUnit;
      item: ItemDef;
      base: {
        hp: number;
        maxHp: number;
        mp: number;
        maxMp: number;
        tili: number;
        hurt: number;
        poison: number;
      };
      isEstimate: boolean;
    },
    ConsumableEffectHookResult
  >;
  /**
   * Rules of the party-select screen before a battle (only shown when the party has optional
   * members). `next(ctx)` returns `{}` (classic screen).
   */
  'battle.getPartySelectConfig': HookEntry<
    {
      battleId: string;
      battleDef: BattleDef;
      party: RoleInstance[];
      requiredIds: string[];
      maxPartySize: number;
    },
    BattlePartySelectConfig
  >;
  /**
   * After the fighters are chosen (screen, `autoTeamMates` or whole party), before the battle is
   * built. Return `selected` (character ids, in order) to change who fights, and `extraUnits` to
   * add units (summons, guests; `controlledBy: 'ai'` = AI plays them). `battle.onInit` sees them.
   */
  'battle.onPartySelected': HookEntry<
    { battleId: string; battleDef: BattleDef; selected: RoleInstance[]; party: RoleInstance[] },
    { selected?: string[]; extraUnits?: BattleExtraUnitSpec[] }
  >;
  'battle.afterSkillHit': HookEntry<
    {
      state: BattleState;
      caster: BattleUnit;
      target: BattleUnit;
      skill: SkillDef;
      skillLevel: number;
      damage: number;
      killed: boolean;
      isExtraCast: boolean;
    },
    { state?: BattleState; popups?: CombatPopup[]; logs?: string[] }
  >;
  'battle.onCastMp': HookEntry<
    {
      caster: BattleUnit;
      skill: SkillDef;
      skillLevel: number;
      /** Level the cast actually uses (the engine lowers it when MP runs short). */
      effectiveLevel: number;
      needMp: number;
      /** Stamina this cast costs. */
      tiliCost: number;
      expGot: number;
      skillExpGain: number;
    },
    {
      needMp?: number;
      tiliCost?: number;
      /** Level used for range, cover and damage (1..rules.maxSkillLevel). */
      effectiveLevel?: number;
      expGot?: number;
      skillExpGain?: number;
      logs?: string[];
    }
  >;
  /**
   * Heal / detox / poison actions, in and out of battle. `base` holds the engine's default change
   * to the target (`hp`, `hurt`, `poison` deltas) and the caster's stamina cost (`tili`, ≥ 0).
   * Return the deltas to use instead (any omitted key keeps the default) plus optional popup text.
   */
  'battle.calcSupportEffect': HookEntry<
    {
      mode: 'heal' | 'depoison' | 'use_poison';
      inBattle: boolean;
      /** True for AI previews (`sdk.battle.query.estimateSupport`): compute only, no side effects. */
      isEstimate?: boolean;
      state?: BattleState;
      casterUnit?: BattleUnit;
      targetUnit?: BattleUnit;
      caster: RoleInstance;
      target: RoleInstance;
      base: SupportEffect;
    },
    Partial<SupportEffect> & { popupText?: string; logs?: string[] }
  >;
  'battle.canDoubleAttack': HookEntry<
    { state: BattleState; caster: BattleUnit; skill: SkillDef },
    boolean
  >;
  'battle.onRest': HookEntry<
    { state: BattleState; unit: BattleUnit },
    { state?: BattleState; popups?: CombatPopup[]; logs?: string[] }
  >;
  'battle.onUnitDeath': HookEntry<
    { state: BattleState; unit: BattleUnit; killer?: BattleUnit },
    void
  >;
  'battle.onVictoryRewards': HookEntry<
    {
      battleDef: BattleDef;
      battleState?: BattleState;
      party: RoleInstance[];
      inventory: InventoryEntry[];
      unitExpBonus: Record<string, number>;
    },
    {
      party: RoleInstance[];
      inventory: InventoryEntry[];
      silverGain: number;
      logs: string[];
    }
  >;
  /**
   * After a fight is decided (any outcome) and the engine applied its own results (victory
   * rewards / defeat revival). Return what to change: the party, inventory, silver and the
   * summary lines shown to the player. Runs before the result panel opens.
   */
  'battle.onBattleEnd': HookEntry<
    {
      state: BattleState;
      battleDef?: BattleDef;
      outcome: 'victory' | 'defeat' | 'retreated';
      party: RoleInstance[];
      inventory: InventoryEntry[];
      silver: number;
      logs: string[];
    },
    { party?: RoleInstance[]; inventory?: InventoryEntry[]; silverGain?: number; logs?: string[] }
  >;
  /**
   * Re-judges whether a fight is over, after every action and turn change. `defaultStatus` is
   * the engine's verdict; return another status to end the fight differently (e.g. surrender
   * after N rounds) or `'ongoing'` to keep it going.
   */
  'battle.checkStatus': HookEntry<
    { state: BattleState; defaultStatus: BattleState['status'] },
    BattleState['status']
  >;
  'battle.getSkillAIStrategy': HookEntry<
    { state: BattleState; caster: BattleUnit; skill: SkillDef },
    'short' | 'normal'
  >;
  'battle.decideAI': HookEntry<
    { state: BattleState; unit: BattleUnit },
    {
      moveTo?: GridCoord;
      skillId?: string;
      targetPos?: GridCoord;
      /** skill | heal | depoison | use_poison | rest | item | wait | custom */
      actionKind?: string;
      /** For `item`: the item to use (player units spend it from the party bag; others do not). */
      itemId?: string;
      /** For `custom`: handed to `battle.aiCustomAction`. */
      customId?: string;
      rest: boolean;
    }
  >;
  /**
   * Performs an AI action a MOD defined itself (`battle.decideAI` returned `actionKind: 'custom'`):
   * summon, swap places, flee… `sdk.battle.*` edits made here apply to the fight. The unit's turn
   * ends unless `endTurn: false`; `ok: false` falls back to resting.
   */
  'battle.aiCustomAction': HookEntry<
    { state: BattleState; unit: BattleUnit; customId: string; targetPos?: GridCoord },
    { ok?: boolean; endTurn?: boolean; logs?: string[]; popups?: Array<{ col?: number; row?: number; unitId?: string; text: string; tone?: CombatPopup['tone'] }> }
  >;

  // ---- Bridge ----
  'bridge.talk': HookEntry<
    { roleId: number; content: string; talkName?: string; talkType?: number; cancel?: boolean },
    { roleId: number; content: string; talkName?: string; talkType?: number; cancel?: boolean }
  >;
  'bridge.addItem': HookEntry<
    { itemId: number; count: number; showHint: boolean; cancel?: boolean },
    { itemId: number; count: number; showHint: boolean; cancel?: boolean }
  >;
  'bridge.addAttr': HookEntry<
    { roleId: number; attrName: string; delta: number; dispName: string; cancel?: boolean },
    { roleId: number; attrName: string; delta: number; dispName: string; cancel?: boolean }
  >;
  'bridge.addEthics': HookEntry<
    { delta: number; cancel?: boolean },
    { delta: number; cancel?: boolean }
  >;
  'bridge.addRepute': HookEntry<
    { delta: number; cancel?: boolean },
    { delta: number; cancel?: boolean }
  >;
  'bridge.join': HookEntry<
    { roleId: number; showHint: boolean; cancel?: boolean },
    { roleId: number; showHint: boolean; cancel?: boolean }
  >;
  'bridge.leave': HookEntry<
    { roleId: number; showHint: boolean; cancel?: boolean },
    { roleId: number; showHint: boolean; cancel?: boolean }
  >;
  'bridge.dead': HookEntry<{ cancel?: boolean }, { cancel?: boolean }>;
  'bridge.showEndScene': HookEntry<
    { options?: import('./types').ShowEndSceneOptions; cancel?: boolean },
    { options?: import('./types').ShowEndSceneOptions; cancel?: boolean }
  >;
  'bridge.tryBattle': HookEntry<
    { battleId: number; overrideResult?: boolean },
    { battleId: number; overrideResult?: boolean }
  >;
  'bridge.openScene': HookEntry<
    { sceneId: number; cancel?: boolean },
    { sceneId: number; cancel?: boolean }
  >;
  'bridge.modifyEvent': HookEntry<
    {
      sc: number;
      evIdx: number;
      canPass: number;
      changeTo: number;
      iEv: number;
      uEv: number;
      eEv: number;
      p0: number;
      p1: number;
      p2: number;
      x: number;
      y: number;
      z: number;
      cancel?: boolean;
    },
    {
      sc: number;
      evIdx: number;
      canPass: number;
      changeTo: number;
      iEv: number;
      uEv: number;
      eEv: number;
      p0: number;
      p1: number;
      p2: number;
      x: number;
      y: number;
      z: number;
      cancel?: boolean;
    }
  >;

  // ---- Game Lifecycle ----
  'game.onNewGame': HookEntry<
    {
      /** Fresh game runtime (party, inventory, flags, modData...). */
      runtime: Record<string, unknown> | null;
      /** The rolled protagonist (`runtime.party[0]`). */
      protagonist: RoleInstance | null;
      /** @deprecated never set; read `runtime.sceneId`. */
      sceneId?: string;
      /** @deprecated never set; read `runtime.party.length`. */
      partySize?: number;
      /** New-game params (`sdk.game.startNewGame({ params })`, title buttons); `{}` by default. */
      params?: Record<string, unknown>;
    },
    void
  >;
  /**
   * Before a new game starts from the title screen. Return `allow: false` to cancel (with a
   * `reason` toast), `confirmText` to ask the player first, or new `params`.
   */
  'game.beforeNewGame': HookEntry<{ params: Record<string, unknown> }, BeforeNewGameResult | null | undefined>;
  /** A MOD settings entry (`ui.getSettingsExtra`) changed; the value is already saved. */
  'game.onSettingChange': HookEntry<{ id: string; value: ModSettingValue }, void>;
  /** Event: a save was just built (before it is written). Mutating `save` is not supported. */
  'game.onSave': HookEntry<{ slotId: string; label: string; save: Record<string, unknown> }, void>;
  /**
   * Event: the game state was restored. From a save slot: `save`, `slotId` and `sceneId` are set;
   * when resuming a session (e.g. back from the editor) only `runtime` is.
   */
  'game.onLoad': HookEntry<
    { runtime: Record<string, unknown> | null; save?: Record<string, unknown>; slotId?: string; sceneId?: string },
    void
  >;
  /**
   * Event: the player transfers saves of the 1.x (Unity) game (`jyx2Meta.v1SaveIds`). `saves` holds the
   * converted 2.0 saves, not yet written (change `save` in place), each with its 1.x archive as `v1`.
   * `files` holds the MOD's own Easy Save files as `{ key: value }` by lower-case name (e.g. `zhoumu.dat`).
   */
  'game.onImportV1': HookEntry<
    {
      saves: Array<{
        save: Record<string, any>;
        v1: { index: number; runtimeVersion: number; modArchiveVersion: number; data: Record<string, any> };
      }>;
      files: Record<string, Record<string, any>>;
    },
    void
  >;
  /** Label of a save being written; return the text to store (`defaultSummary` is the engine's). */
  'game.formatSaveSummary': HookEntry<
    {
      save: SaveSummaryInput;
      defaultSummary: string;
      slotId: string;
      /** Same as `defaultSummary` (older name). */
      summary: string;
    },
    string
  >;
  /**
   * Veto a save (manual or `isAuto` autosave). Runs before writing and when the save screen opens
   * (buttons are disabled and `reason` is shown). `next(ctx)` applies `jyx2Meta.saveWorldMapOnly`.
   */
  'game.canSave': HookEntry<
    { slotId: string; sceneId: string; isWorldMap: boolean; inBattle: boolean; isEventRunning: boolean; isAuto: boolean },
    { allow: boolean; reason?: string }
  >;
  /** Veto loading a save slot while playing (load screen buttons are disabled and `reason` shown). */
  'game.canLoad': HookEntry<
    { slotId: string; sceneId: string; inBattle: boolean; isEventRunning: boolean },
    { allow: boolean; reason?: string }
  >;
  /**
   * Before any scene change. `source`: `portal` (walking through / world-map link), `story`
   * (story teleport), `mod` (`sdk.state.teleport`), `debug` (console `tp`). `isDebug` is kept for
   * old scripts (true only for `debug`).
   */
  'game.onBeforeTeleport': HookEntry<
    {
      fromSceneId: string;
      toSceneId: string;
      source: TeleportSource;
      fromIsWorldMap?: boolean;
      toIsWorldMap?: boolean;
      force?: boolean;
      isDebug?: boolean;
    },
    { allow: boolean; reason?: string; targetSceneId?: string }
  >;
  'game.onAfterTeleport': HookEntry<
    { fromSceneId: string; toSceneId: string; fromWorldMap?: boolean; toWorldMap?: boolean },
    void
  >;

  // ---- Console ----
  /**
   * Gate the debug console (backtick hotkey and the system menu button). Return `false` or
   * `{ allow: false, reason }` to disable it, e.g. outside a debug build or during online play.
   */
  'console.canOpen': HookEntry<
    { source: 'hotkey' | 'menu'; inBattle: boolean; isEventRunning: boolean },
    boolean | { allow: boolean; hidden?: boolean; reason?: string }
  >;
  'console.onCommand': HookEntry<
    { raw: string; cmd: string; args: string[] },
    { handled: boolean; message?: string; closeConsole?: boolean }
  >;

  // ---- UI ----
  'ui.getRolePanelExtra': HookEntry<{ role?: RoleInstance }, RolePanelExtraData>;
  /**
   * Battle HUD extras for the active unit. Also asked by the engine before each built-in action:
   * `hiddenActions` / `disabledActions` are refused for that unit (AI included).
   */
  'ui.getBattleHudExtra': HookEntry<
    { battle?: BattleState; activeUnit?: BattleUnit | null },
    BattleHudExtraData
  >;
  /**
   * Unit sheet of the battle inspect panel (click a unit / `sdk.battle.inspectUnit`): attribute
   * grid, switchable martial-arts columns and extra pages. Return null for the compact panel.
   */
  'ui.getBattleInspectExtra': HookEntry<
    { battle?: BattleState; unit: BattleUnit },
    BattleInspectExtraData | null | undefined
  >;
  'ui.getMainHudExtra': HookEntry<
    {
      sceneId?: string;
      playerPos?: { x: number; y: number; z: number; rotY: number } | null;
      runtime?: Record<string, unknown>;
      scene?: Record<string, unknown>;
    },
    MainHudExtraData
  >;
  /**
   * Shop contents and currency. `shopId` may name no `mod.shops` entry (opened with
   * `ctx.openShop(id)` / `sdk.ui.openShop(id)`): then `items` here is the whole stock.
   */
  'ui.getShopConfig': HookEntry<
    { shopId: string; shop?: ShopDef; runtime?: Record<string, unknown> },
    ShopConfigExtension | null | undefined
  >;
  /**
   * Sub-tabs shown under the bag's current tab (`all`, `quest`, `consumable`, `equip`, `manual`,
   * `hidden`). `subTab` is the one the player picked (or `sdk.ui.openBag({ subTab })` asked for).
   */
  'ui.getBagTabs': HookEntry<
    { tab: string; subTab?: string; runtime?: Record<string, unknown> },
    BagTabsExtension | null | undefined
  >;
  /** Whether an item is listed under the bag's current tab / sub-tab (`defaultVisible` = engine's answer). */
  'ui.filterBagItem': HookEntry<
    { item: ItemDef; count: number; tab: string; subTab?: string; defaultVisible: boolean },
    boolean
  >;
  'ui.getItemDescription': HookEntry<{ item: ItemDef; defaultText: string }, string>;
  'ui.getItemNameColor': HookEntry<{ item: ItemDef }, string | undefined>;
  'ui.getVersionBanner': HookEntry<Record<string, unknown>, VersionBannerExtension>;
  'ui.getLoadingScreen': HookEntry<LoadingScreenContext, LoadingScreenConfig | null | undefined>;
  /** Extra title-screen menu buttons, shown after "New game". */
  'ui.getTitleButtons': HookEntry<{ mod: Record<string, unknown> }, TitleMenuButton[]>;
  /** Heading, attribute list and notes of the protagonist roll panel. */
  'ui.getRollPanelExtra': HookEntry<
    { role: RoleInstance; params: Record<string, unknown> },
    RollPanelExtraData | null | undefined
  >;
  /**
   * MOD entries on the game settings screen ("MOD" tab). Values are saved per MOD in
   * `sdk.storage` under `settings.<id>` (read them with `sdk.game.getSetting(id)`).
   */
  'ui.getSettingsExtra': HookEntry<Record<string, unknown>, ModSettingEntry[]>;
  'ui.renderCustomPanel': HookEntry<
    {
      panelId: string;
      activeTabId?: string;
      params: Record<string, unknown>;
      runtime?: Record<string, unknown>;
      battle?: BattleState;
    },
    CustomPanelSpec | undefined
  >;
}

export type CoreHookName = keyof CoreHookMap;
