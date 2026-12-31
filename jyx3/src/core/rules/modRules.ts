import type { ModRules, SceneDef, SexDef } from '../schema/modSchema';

export const DEFAULT_EXPLORE_PLAYER_SPEED = 7.8;
export const DEFAULT_WORLD_MAP_PLAYER_SPEED = 12.0;

/**
 * Engine-wide limits a MOD may raise or lower (`ModPackage.rules`). Everything defaults to the
 * classic values, so a MOD without `rules` plays exactly as before. Gameplay that depends on the
 * MOD's own state (difficulty, NG+) stays in MOD hooks such as `rpg.limitAttrs` / `rpg.getMaxLevel`;
 * these are only the baseline numbers the engine itself clamps to.
 */
export interface ResolvedModRules {
  maxSkillLevel: number;
  maxTeamSize: number;
  maxBattlePartySize: number;
  defaultMaxLevel: number;
  /** How many different skills a role may know (classic 10). */
  maxSkillCount: number;
  attrCaps: Record<RoleAttrCapKey, number>;
  /** Lower bound per role attribute (classic 0, or 1 for maxHp/attack/qinggong/iq); may be negative (e.g. `pinde`). */
  attrMins: Record<RoleAttrCapKey, number>;
  /** Speeds the battle HUD speed button cycles through; `null` = engine default (1× / 2× / 3×). */
  battleSpeedSteps: number[] | null;
  /** Battle EXP is split among surviving members who fought (classic JYX2). */
  battleExpSplit: boolean;
  /** Default level-up growth formula. */
  levelUpFormula: 'default' | 'jyx2';
  /** Sex ids, names and engine meaning (classic JYX2 0 male / 1 female / 2 eunuch). */
  sexes: readonly SexDef[];
  /** Custom player movement speed (m/s) in exploration scenes; `null` = engine default (7.8). */
  explorePlayerSpeed: number | null;
  /** Custom player movement speed (m/s) on the world map; `null` = engine default (12.0). */
  worldMapPlayerSpeed: number | null;
}

export type RoleAttrCapKey =
  | 'maxHp' | 'maxMp' | 'tili' | 'hurt' | 'poison' | 'attack' | 'defence' | 'qinggong' | 'iq'
  | 'heal' | 'usePoison' | 'dePoison' | 'antiPoison' | 'quanzhang' | 'yujian' | 'shuadao'
  | 'qimen' | 'anqi' | 'wuxuechangshi' | 'pinde' | 'shengwang' | 'attackPoison';

export const CLASSIC_ATTR_CAPS: Readonly<Record<RoleAttrCapKey, number>> = Object.freeze({
  maxHp: 999, maxMp: 999, tili: 100, hurt: 100, poison: 100, attack: 100, defence: 100,
  qinggong: 100, iq: 100, heal: 100, usePoison: 100, dePoison: 100, antiPoison: 100,
  quanzhang: 100, yujian: 100, shuadao: 100, qimen: 100, anqi: 100, wuxuechangshi: 100,
  pinde: 100, shengwang: 999, attackPoison: 100,
});

export const CLASSIC_ATTR_MINS: Readonly<Record<RoleAttrCapKey, number>> = Object.freeze({
  maxHp: 1, maxMp: 0, tili: 0, hurt: 0, poison: 0, attack: 1, defence: 0,
  qinggong: 1, iq: 1, heal: 0, usePoison: 0, dePoison: 0, antiPoison: 0,
  quanzhang: 0, yujian: 0, shuadao: 0, qimen: 0, anqi: 0, wuxuechangshi: 0,
  pinde: 0, shengwang: 0, attackPoison: 0,
});

export const CLASSIC_RULES: Readonly<ResolvedModRules> = Object.freeze({
  maxSkillLevel: 10,
  maxTeamSize: 6,
  maxBattlePartySize: 6,
  defaultMaxLevel: 30,
  maxSkillCount: 10,
  attrCaps: CLASSIC_ATTR_CAPS,
  attrMins: CLASSIC_ATTR_MINS,
  battleSpeedSteps: null,
  battleExpSplit: false,
  levelUpFormula: 'default',
  sexes: Object.freeze([
    { id: 0, name: '男', kind: 'male' },
    { id: 1, name: '女', kind: 'female' },
    { id: 2, name: '太监', kind: 'eunuch' },
  ] satisfies SexDef[]),
  explorePlayerSpeed: null,
  worldMapPlayerSpeed: null,
});

export function resolveModRules(rules: ModRules | undefined | null): ResolvedModRules {
  if (!rules) return CLASSIC_RULES;
  return {
    maxSkillLevel: rules.maxSkillLevel ?? CLASSIC_RULES.maxSkillLevel,
    maxTeamSize: rules.maxTeamSize ?? CLASSIC_RULES.maxTeamSize,
    maxBattlePartySize: rules.maxBattlePartySize ?? CLASSIC_RULES.maxBattlePartySize,
    defaultMaxLevel: rules.defaultMaxLevel ?? CLASSIC_RULES.defaultMaxLevel,
    maxSkillCount: rules.maxSkillCount ?? CLASSIC_RULES.maxSkillCount,
    attrCaps: { ...CLASSIC_ATTR_CAPS, ...(rules.attrCaps ?? {}) },
    attrMins: resolveAttrMins(rules.attrMins),
    battleSpeedSteps: rules.battleSpeedSteps?.length ? [...rules.battleSpeedSteps] : null,
    battleExpSplit: rules.battleExpSplit ?? CLASSIC_RULES.battleExpSplit,
    levelUpFormula: rules.levelUpFormula ?? CLASSIC_RULES.levelUpFormula,
    sexes: rules.sexes?.length ? rules.sexes.map((s) => ({ ...s })) : CLASSIC_RULES.sexes,
    explorePlayerSpeed:
      typeof rules.explorePlayerSpeed === 'number' && Number.isFinite(rules.explorePlayerSpeed)
        ? rules.explorePlayerSpeed
        : null,
    worldMapPlayerSpeed:
      typeof rules.worldMapPlayerSpeed === 'number' && Number.isFinite(rules.worldMapPlayerSpeed)
        ? rules.worldMapPlayerSpeed
        : null,
  };
}

/**
 * Resolves the effective player movement speed (m/s) for a scene (#1569):
 * scene override > MOD rules (`explorePlayerSpeed` / `worldMapPlayerSpeed`) > scene meta > engine default.
 * Explicit scene or MOD rule speeds bypass the legacy world map `>= 12.0` clamp.
 */
export function resolveScenePlayerSpeed(
  sceneDef: Pick<SceneDef, 'isWorldMap' | 'playerSpeed'>,
  rules: Pick<ResolvedModRules, 'explorePlayerSpeed' | 'worldMapPlayerSpeed'>,
  metaPlayerSpeed?: number
): number {
  if (typeof sceneDef.playerSpeed === 'number' && Number.isFinite(sceneDef.playerSpeed) && sceneDef.playerSpeed > 0) {
    return sceneDef.playerSpeed;
  }
  const ruleSpeed = sceneDef.isWorldMap ? rules.worldMapPlayerSpeed : rules.explorePlayerSpeed;
  if (typeof ruleSpeed === 'number' && Number.isFinite(ruleSpeed) && ruleSpeed > 0) {
    return ruleSpeed;
  }
  if (typeof metaPlayerSpeed === 'number' && Number.isFinite(metaPlayerSpeed) && metaPlayerSpeed > 0.5) {
    return sceneDef.isWorldMap
      ? Math.max(metaPlayerSpeed, DEFAULT_WORLD_MAP_PLAYER_SPEED)
      : metaPlayerSpeed;
  }
  return sceneDef.isWorldMap ? DEFAULT_WORLD_MAP_PLAYER_SPEED : DEFAULT_EXPLORE_PLAYER_SPEED;
}

/** Only `pinde` may go below the classic floor (role schemas reject other negative values). */
function resolveAttrMins(mins: ModRules['attrMins']): Record<RoleAttrCapKey, number> {
  const out = { ...CLASSIC_ATTR_MINS };
  for (const [key, val] of Object.entries(mins ?? {}) as Array<[RoleAttrCapKey, number | undefined]>) {
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    out[key] = key === 'pinde' ? Math.trunc(val) : Math.max(CLASSIC_ATTR_MINS[key], Math.trunc(val));
  }
  return out;
}

/** `runtime.modData` key holding a save's overrides written by `sdk.state.setRules`. */
export const SAVE_RULES_KEY = '__engine.rules';

/** MOD rules with a save's overrides on top (`attrCaps` / `attrMins` merge per attribute). */
export function mergeModRules(
  base: ModRules | undefined | null,
  patch: ModRules | undefined | null
): ModRules | undefined {
  if (!patch) return base ?? undefined;
  if (!base) return patch;
  const attrCaps = base.attrCaps || patch.attrCaps ? { ...base.attrCaps, ...patch.attrCaps } : undefined;
  const attrMins = base.attrMins || patch.attrMins ? { ...base.attrMins, ...patch.attrMins } : undefined;
  return { ...base, ...patch, ...(attrCaps ? { attrCaps } : {}), ...(attrMins ? { attrMins } : {}) };
}

let source: () => ModRules | undefined | null = () => undefined;
let cachedInput: ModRules | undefined | null;
let cached: ResolvedModRules = CLASSIC_RULES;

/** The store points this at the active MOD; tests and tools can point it anywhere. */
export function setModRulesSource(getter: () => ModRules | undefined | null): void {
  source = getter;
  cachedInput = undefined;
  cached = CLASSIC_RULES;
}

/** Limits of the active MOD (classic values when it declares none). */
export function getModRules(): ResolvedModRules {
  const input = source();
  if (input !== cachedInput) {
    cachedInput = input;
    cached = resolveModRules(input);
  }
  return cached;
}
