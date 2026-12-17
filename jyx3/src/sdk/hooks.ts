import type {
  BattleDef,
  BattleHudExtraData,
  BattleState,
  BattleUnit,
  CharacterDef,
  CombatPopup,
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
  VersionBannerExtension,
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
export interface CoreHookMap {
  // ---- RPG ----
  'rpg.getLevelUpExp': HookEntry<{ level: number; role?: RoleInstance }, number>;
  'rpg.getMaxLevel': HookEntry<{ role: RoleInstance }, number>;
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
  'rpg.onLearnMagic': HookEntry<
    { role: RoleInstance; skillId: string; maxSkills: number },
    { ok: boolean; role: RoleInstance; reason?: string; log?: string }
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
    { role: RoleInstance; charDef: CharacterDef; customName?: string; useJyx2Bounds: boolean },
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
  'battle.calcSkillDamage': HookEntry<
    {
      caster: BattleUnit;
      target: BattleUnit;
      skill: SkillDef;
      skillLevel: number;
      baseDamage: number;
      isEstimate: boolean;
    },
    DamageHookResult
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
      needMp: number;
      expGot: number;
      skillExpGain: number;
    },
    { needMp?: number; expGot?: number; skillExpGain?: number; logs?: string[] }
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
  'battle.decideAI': HookEntry<
    { state: BattleState; unit: BattleUnit },
    {
      moveTo?: GridCoord;
      skillId?: string;
      targetPos?: GridCoord;
      actionKind?: string;
      rest: boolean;
    }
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
  'bridge.showEndScene': HookEntry<{ cancel?: boolean }, { cancel?: boolean }>;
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
  'game.onNewGame': HookEntry<{ sceneId?: string; partySize?: number }, void>;
  'game.onSave': HookEntry<{ slotId: string; label: string }, { label?: string }>;
  'game.onLoad': HookEntry<{ slotId: string; sceneId?: string }, void>;
  'game.formatSaveSummary': HookEntry<{ slotId: string; summary: string }, string>;
  'game.onBeforeTeleport': HookEntry<
    { fromSceneId: string; toSceneId: string; fromIsWorldMap?: boolean; force?: boolean; isDebug?: boolean },
    { allow: boolean; reason?: string; targetSceneId?: string }
  >;
  'game.onAfterTeleport': HookEntry<
    { fromSceneId: string; toSceneId: string; fromWorldMap?: boolean; toWorldMap?: boolean },
    void
  >;

  // ---- Console ----
  'console.onCommand': HookEntry<
    { raw: string; cmd: string; args: string[] },
    { handled: boolean; message?: string; closeConsole?: boolean }
  >;

  // ---- UI ----
  'ui.getRolePanelExtra': HookEntry<{ role?: RoleInstance }, RolePanelExtraData>;
  'ui.getBattleHudExtra': HookEntry<{ battle?: BattleState }, BattleHudExtraData>;
  'ui.getMainHudExtra': HookEntry<{ sceneId?: string }, MainHudExtraData>;
  'ui.getShopConfig': HookEntry<{ shop?: ShopDef }, ShopConfigExtension>;
  'ui.getItemDescription': HookEntry<{ item: ItemDef; defaultText: string }, string>;
  'ui.getItemNameColor': HookEntry<{ item: ItemDef }, string | undefined>;
  'ui.getVersionBanner': HookEntry<Record<string, unknown>, VersionBannerExtension>;
  'ui.getLoadingScreen': HookEntry<LoadingScreenContext, LoadingScreenConfig | null | undefined>;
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
