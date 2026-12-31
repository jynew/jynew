import { overridable } from '../../runtime/engineOverrides';
import { toLuaArray, type CoreHookInvoker } from '../../extensions/coreHookTypes';
import type { CharacterDef, ItemDef, ModPackage } from '../../schema/modSchema';
import type { InventoryEntry, RoleInstance } from '../../schema/saveSchema';
import { t, tMod } from '../../i18n';
import { getModRules } from '../../rules/modRules';
import { matchesNeedSexual, normalizeSex, sexKind } from '../../rpg/sex';

function normalizeRoleFromHook(raw: unknown, fallback: RoleInstance): RoleInstance {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Partial<RoleInstance>;
  return {
    ...fallback,
    ...r,
    skills:
      r.skills !== undefined
        ? toLuaArray<RoleInstance['skills'][number]>(r.skills).map((s) => ({
            skillId: String(s.skillId),
            level: Number(s.level) || 1,
            exp: Number(s.exp) || 0,
          }))
        : fallback.skills,
  };
}

export interface EffectiveStats {
  attack: number;
  defence: number;
  qinggong: number;
  maxHp: number;
  maxMp: number;
  attackPoison: number;
  quanzhang: number;
  yujian: number;
  shuadao: number;
  qimen: number;
  anqi: number;
  heal: number;
  usePoison: number;
  dePoison: number;
  antiPoison: number;
  wuxuechangshi: number;
  pinde: number;
}

export const JYX2_LEVEL_UP_EXP = [
  50, 150, 300, 500, 750, 1050, 1400, 1800, 2250, 2750,
  3850, 5050, 6350, 7750, 9250, 10850, 12550, 14350, 16750, 18250,
  21400, 24700, 28150, 31750, 35500, 39400, 43450, 47650, 52000, 60000,
];

function expNeededForLevelImpl(
  level: number,
  role?: RoleInstance,
  hooks?: CoreHookInvoker | null
): number {
  const defaultCalc = (lv: number) => {
    if (lv >= 1 && lv <= JYX2_LEVEL_UP_EXP.length) {
      return JYX2_LEVEL_UP_EXP[lv - 1];
    }
    return 100 * lv + (lv - 1) * 40;
  };
  if (hooks?.hasHook('rpg.getLevelUpExp')) {
    const out = hooks.invokeHookSync(
      'rpg.getLevelUpExp',
      { level, role },
      (ctx) => defaultCalc(Number(ctx.level) || level)
    );
    const num = Number(out);
    if (Number.isFinite(num) && num >= 0) return Math.floor(num);
  }
  return defaultCalc(level);
}
export const expNeededForLevel = overridable('rpg.expNeededForLevel', expNeededForLevelImpl);


function limitRoleAttrsImpl(
  role: RoleInstance,
  inParty = true,
  hooks?: CoreHookInvoker | null,
  effCap?: { maxHp?: number; maxMp?: number }
): RoleInstance {
  const defaultLimit = (r: RoleInstance): RoleInstance => {
    const rules = getModRules();
    const caps = rules.attrCaps;
    const mins = rules.attrMins;
    const clamp = (key: keyof typeof caps, val: number) =>
      Math.max(mins[key], Math.min(caps[key], Math.trunc(Number(val) || 0)));
    const next: RoleInstance = {
      ...r,
      skills: r.skills.map((s) => ({
        ...s,
        level: Math.max(1, Math.min(rules.maxSkillLevel, Math.trunc(Number(s.level) || 1))),
      })),
    };
    if (inParty) {
      next.maxHp = Math.max(1, clamp('maxHp', next.maxHp));
      next.maxMp = Math.max(0, clamp('maxMp', next.maxMp));
    } else {
      // Non-party roles (e.g., boss enemies whose maxHp/maxMp intentionally exceed party caps)
      // must not have their maxHp/maxMp forcibly clamped down.
      next.maxHp = Math.max(1, Math.trunc(Number(next.maxHp) || 1));
      next.maxMp = Math.max(0, Math.trunc(Number(next.maxMp) || 0));
    }
    const hpCap = Math.max(next.maxHp, Math.trunc(effCap?.maxHp ?? next.maxHp));
    const mpCap = Math.max(next.maxMp, Math.trunc(effCap?.maxMp ?? next.maxMp));
    next.hp = Math.max(0, Math.min(hpCap, Math.trunc(next.hp)));
    next.mp = Math.max(0, Math.min(mpCap, Math.trunc(next.mp)));
    next.tili = clamp('tili', next.tili);
    next.hurt = clamp('hurt', next.hurt);
    next.poison = clamp('poison', next.poison);
    if (inParty) {
      const keys = [
        'attack', 'defence', 'qinggong', 'iq', 'heal', 'usePoison', 'dePoison', 'antiPoison',
        'quanzhang', 'yujian', 'shuadao', 'qimen', 'anqi', 'wuxuechangshi', 'pinde', 'shengwang',
        'attackPoison',
      ] as const;
      for (const key of keys) next[key] = clamp(key, next[key]);
    }
    return next;
  };
  if (hooks?.hasHook('rpg.limitAttrs')) {
    const out = hooks.invokeHookSync(
      'rpg.limitAttrs',
      { role, inParty },
      (ctx) => defaultLimit(normalizeRoleFromHook(ctx.role, role))
    );
    return normalizeRoleFromHook(out, role);
  }
  return defaultLimit(role);
}
export const limitRoleAttrs = overridable('rpg.limitRoleAttrs', limitRoleAttrsImpl);

/** A role's stamina cap: the MOD's `rpg.getMaxTili` answer, else `rules.attrCaps.tili`. */
export function getRoleMaxTili(role: RoleInstance, hooks?: CoreHookInvoker | null): number {
  const fallback = getModRules().attrCaps.tili;
  if (!hooks?.hasHook('rpg.getMaxTili')) return fallback;
  const v = Math.floor(Number(hooks.invokeHookSync('rpg.getMaxTili', { role }, () => fallback)));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Where a skill is being learned (`rpg.onLearnMagic` ctx `source`). */
export type LearnMagicSource = 'manual' | 'story' | 'setOneMagic';

export interface LearnMagicOptions {
  source: LearnMagicSource;
  hooks?: CoreHookInvoker | null;
  /** `setOneMagic`: put the skill at this slot with exactly `setLevel` instead of learning +1. */
  slotIndex?: number;
  setLevel?: number;
  /** Cultivation manual being studied (`source: 'manual'`). */
  itemId?: string;
}

/**
 * `0` ok · `-1` bad skill id · `-2` already at max level · `-3` no free skill slot · `-4` unknown
 * skill (same codes as the classic `RoleInstance.LearnMagic`).
 */
export type LearnMagicCode = 0 | -1 | -2 | -3 | -4;

export interface LearnMagicResult {
  ok: boolean;
  code: LearnMagicCode;
  role: RoleInstance;
  reason?: string;
  log?: string;
}

/**
 * Teaches `skillId` to a role (new skill at level 1, or +1 level up to `rules.maxSkillLevel`),
 * through the `rpg.onLearnMagic` hook. Never mutates `role`.
 */
export function learnMagicOnRole(
  role: RoleInstance,
  skillId: string,
  opts: LearnMagicOptions,
  skillExists: (id: string) => boolean = () => true
): LearnMagicResult {
  const rules = getModRules();
  const sid = String(skillId ?? '');
  const existing = role.skills.find((s) => s.skillId === sid);
  const defaultLearn = (r: RoleInstance): LearnMagicResult => {
    const next: RoleInstance = { ...r, skills: r.skills.map((s) => ({ ...s })) };
    if (!sid || sid === '-1' || sid === '0') return { ok: false, code: -1, role: r };
    if (!skillExists(sid)) return { ok: false, code: -4, role: r };
    if (opts.setLevel !== undefined) {
      const level = Math.max(1, Math.min(rules.maxSkillLevel, Math.trunc(Number(opts.setLevel) || 1)));
      next.skills[Math.max(0, Math.trunc(Number(opts.slotIndex) || 0))] = { skillId: sid, level, exp: 0 };
      next.skills = next.skills.filter(Boolean);
      return { ok: true, code: 0, role: next };
    }
    const cur = next.skills.find((s) => s.skillId === sid);
    if (cur) {
      if (cur.level >= rules.maxSkillLevel) {
        return { ok: false, code: -2, role: r, reason: t('该武学已达最高等级') };
      }
      cur.level += 1;
      return { ok: true, code: 0, role: next };
    }
    if (next.skills.length >= rules.maxSkillCount) {
      return { ok: false, code: -3, role: r, reason: t('已学武学已达上限（{max}种）', { max: rules.maxSkillCount }) };
    }
    next.skills.push({ skillId: sid, level: 1, exp: 0 });
    return { ok: true, code: 0, role: next };
  };
  if (!opts.hooks?.hasHook('rpg.onLearnMagic')) return defaultLearn(role);
  const out = opts.hooks.invokeHookSync(
    'rpg.onLearnMagic',
    {
      role,
      skillId: sid,
      source: opts.source,
      currentLevel: existing?.level ?? 0,
      maxLevel: rules.maxSkillLevel,
      maxSkills: rules.maxSkillCount,
      ...(opts.setLevel !== undefined ? { setLevel: opts.setLevel, slotIndex: opts.slotIndex ?? 0 } : {}),
      ...(opts.itemId ? { itemId: opts.itemId } : {}),
    },
    (ctx) => defaultLearn(normalizeRoleFromHook(ctx.role, role))
  ) as Partial<LearnMagicResult> | null | undefined;
  if (!out || typeof out !== 'object') return defaultLearn(role);
  const ok = out.ok !== false;
  const code = (Number.isInteger(out.code) ? out.code : ok ? 0 : -1) as LearnMagicCode;
  return {
    ok,
    code,
    role: ok ? normalizeRoleFromHook(out.role, role) : role,
    ...(typeof out.reason === 'string' && out.reason ? { reason: out.reason } : {}),
    ...(typeof out.log === 'string' && out.log ? { log: out.log } : {}),
  };
}


export function createRoleInstance(def: CharacterDef): RoleInstance {
  return {
    characterId: def.id,
    name: def.name,
    title: def.title,
    portraitId: def.portraitId,
    modelStyle: def.modelStyle,
    sex: normalizeSex(def.sex),
    level: def.level,
    exp: def.exp,
    hp: def.maxHp,
    maxHp: def.maxHp,
    mp: def.maxMp,
    maxMp: def.maxMp,
    mpType: def.mpType,
    tili: 100,
    hurt: 0,
    poison: 0,
    attack: def.attack,
    defence: def.defence,
    qinggong: def.qinggong,
    iq: def.iq,
    heal: def.heal,
    usePoison: def.usePoison,
    dePoison: def.dePoison,
    antiPoison: def.antiPoison,
    quanzhang: def.quanzhang,
    yujian: def.yujian,
    shuadao: def.shuadao,
    qimen: def.qimen,
    anqi: def.anqi,
    wuxuechangshi: def.wuxuechangshi,
    pinde: def.pinde,
    shengwang: def.shengwang,
    attackPoison: def.attackPoison,
    zuoyouhubo: def.zuoyouhubo,
    hpInc: def.hpInc,
    skills: def.skills.map((s) => ({
      skillId: s.skillId,
      level: s.level,
      exp: 0,
    })),
    weaponId: def.weaponId,
    armorId: def.armorId,
    xiulianItemId: undefined,
    expForItem: 0,
    expForMakeItem: 0,
  };
}

/**
 * 1:1 authentic jyx2 RandomPropertyComponent / GameMainMenu.GenerateRamdomPro stat roller:
 * HpInc 3-7 (MaxHp = HpInc*3 + 29), MaxMp 30-40, Attack/Qinggong/Defence/Heal/UsePoison/
 * DePoison/Quanzhang/Yujian/Shuadao/Anqi/Qimen 20-30, weighted IQ distribution (cheating=max).
 */
export function rollJyx2ProtagonistStats(
  def: CharacterDef,
  customName?: string,
  rng: () => number = Math.random,
  cheating = false
): RoleInstance {
  const roll = (min: number, max: number) =>
    Math.floor(rng() * (max - min + 1)) + min;
  const role = createRoleInstance(def);
  if (customName && customName.trim()) {
    role.name = customName.trim();
  }
  role.mpType = cheating ? 'harmony' : (roll(0, 1) === 0 ? 'yin' : 'yang');
  role.hpInc = cheating ? 7 : roll(3, 7);
  role.maxHp = role.hpInc * 3 + 29;
  role.hp = role.maxHp;
  role.maxMp = cheating ? 40 : roll(30, 40);
  role.mp = role.maxMp;
  role.attack = cheating ? 30 : roll(20, 30);
  role.qinggong = cheating ? 30 : roll(20, 30);
  role.defence = cheating ? 30 : roll(20, 30);
  role.heal = cheating ? 30 : roll(20, 30);
  role.usePoison = cheating ? 30 : roll(20, 30);
  role.dePoison = cheating ? 30 : roll(20, 30);
  role.quanzhang = cheating ? 30 : roll(20, 30);
  role.yujian = cheating ? 30 : roll(20, 30);
  role.shuadao = cheating ? 30 : roll(20, 30);
  role.anqi = cheating ? 30 : roll(20, 30);
  role.qimen = cheating ? 30 : roll(20, 30);
  const iqSeed = cheating ? 9 : roll(0, 9);
  if (iqSeed < 2) role.iq = roll(0, 35) + 30;
  else if (iqSeed <= 7) role.iq = roll(0, 20) + 60;
  else role.iq = roll(0, 20) + 75;
  role.zuoyouhubo = role.iq <= 45;
  return role;
}

/**
 * General protagonist stat roller for non-JYX2 custom MODs.
 */
export function rollProtagonistStats(
  def: CharacterDef,
  customName?: string,
  rng: () => number = Math.random,
  useJyx2Bounds = false,
  hooks?: CoreHookInvoker | null,
  /** New-game params handed to `rpg.onRollProtagonist` (`sdk.game.startNewGame`). */
  params: Record<string, unknown> = {},
  cheating = false
): RoleInstance {
  const defaultRoll = (): RoleInstance => {
    if (useJyx2Bounds) {
      return rollJyx2ProtagonistStats(def, customName, rng, cheating);
    }
    const roll = (min: number, max: number) =>
      Math.floor(rng() * (max - min + 1)) + min;
    const role = createRoleInstance(def);
    if (customName && customName.trim()) {
      role.name = customName.trim();
    }
    role.maxHp = roll(Math.max(120, def.maxHp - 30), def.maxHp + 45);
    role.hp = role.maxHp;
    role.maxMp = roll(Math.max(80, def.maxMp - 25), def.maxMp + 40);
    role.mp = role.maxMp;
    role.attack = roll(Math.max(18, def.attack - 5), def.attack + 8);
    role.defence = roll(Math.max(12, def.defence - 4), def.defence + 6);
    role.qinggong = roll(Math.max(20, def.qinggong - 5), def.qinggong + 8);
    role.iq = roll(35, 95);
    role.quanzhang = roll(15, 35);
    role.yujian = roll(15, 35);
    role.shuadao = roll(12, 30);
    role.qimen = roll(10, 28);
    role.anqi = roll(10, 28);
    role.heal = roll(5, 25);
    role.zuoyouhubo = role.iq <= 45;
    return role;
  };
  const rolled = defaultRoll();
  if (hooks?.hasHook('rpg.onRollProtagonist')) {
    const out = hooks.invokeHookSync(
      'rpg.onRollProtagonist',
      { role: rolled, charDef: def, customName, useJyx2Bounds, params, cheating },
      (ctx) => normalizeRoleFromHook(ctx.role, rolled)
    );
    return normalizeRoleFromHook(out, rolled);
  }
  return rolled;
}

function getEffectiveStatsImpl(
  role: RoleInstance,
  itemsById: Map<string, ItemDef>,
  hooks?: CoreHookInvoker | null
): EffectiveStats {
  const weapon = role.weaponId ? itemsById.get(role.weaponId) : undefined;
  const armor = role.armorId ? itemsById.get(role.armorId) : undefined;
  const defaultEff = (): EffectiveStats => ({
    attack: role.attack + (weapon?.attack ?? 0) + (armor?.attack ?? 0),
    defence: role.defence + (weapon?.defence ?? 0) + (armor?.defence ?? 0),
    qinggong: role.qinggong + (weapon?.qinggong ?? 0) + (armor?.qinggong ?? 0),
    maxHp: role.maxHp + (weapon?.maxHp ?? 0) + (armor?.maxHp ?? 0),
    maxMp: role.maxMp + (weapon?.maxMp ?? 0) + (armor?.maxMp ?? 0),
    attackPoison:
      role.attackPoison +
      (weapon?.poisonAttack ?? 0) +
      (armor?.poisonAttack ?? 0),
    quanzhang: role.quanzhang + (weapon?.quanzhangGain ?? 0) + (armor?.quanzhangGain ?? 0),
    yujian: role.yujian + (weapon?.yujianGain ?? 0) + (armor?.yujianGain ?? 0),
    shuadao: role.shuadao + (weapon?.shuadaoGain ?? 0) + (armor?.shuadaoGain ?? 0),
    qimen: role.qimen + (weapon?.qimenGain ?? 0) + (armor?.qimenGain ?? 0),
    anqi: role.anqi + (weapon?.anqiGain ?? 0) + (armor?.anqiGain ?? 0),
    heal: role.heal + (weapon?.healGain ?? 0) + (armor?.healGain ?? 0),
    usePoison: role.usePoison + (weapon?.usePoisonGain ?? 0) + (armor?.usePoisonGain ?? 0),
    dePoison: role.dePoison + (weapon?.dePoisonGain ?? 0) + (armor?.dePoisonGain ?? 0),
    antiPoison: role.antiPoison + (weapon?.antiPoisonGain ?? 0) + (armor?.antiPoisonGain ?? 0),
    wuxuechangshi: role.wuxuechangshi + (weapon?.wuxueGain ?? 0) + (armor?.wuxueGain ?? 0),
    pinde: role.pinde + (weapon?.pindeGain ?? 0) + (armor?.pindeGain ?? 0),
  });
  if (hooks?.hasHook('rpg.getEffectiveStats')) {
    const out = hooks.invokeHookSync(
      'rpg.getEffectiveStats',
      { role, weapon: weapon ?? null, armor: armor ?? null },
      () => defaultEff()
    );
    if (out && typeof out === 'object') {
      const fb = defaultEff();
      const o = out as Partial<EffectiveStats>;
      const pick = (k: keyof EffectiveStats) => (typeof o[k] === 'number' ? o[k]! : fb[k]);
      return {
        attack: pick('attack'),
        defence: pick('defence'),
        qinggong: pick('qinggong'),
        maxHp: pick('maxHp'),
        maxMp: pick('maxMp'),
        attackPoison: pick('attackPoison'),
        quanzhang: pick('quanzhang'),
        yujian: pick('yujian'),
        shuadao: pick('shuadao'),
        qimen: pick('qimen'),
        anqi: pick('anqi'),
        heal: pick('heal'),
        usePoison: pick('usePoison'),
        dePoison: pick('dePoison'),
        antiPoison: pick('antiPoison'),
        wuxuechangshi: pick('wuxuechangshi'),
        pinde: pick('pinde'),
      };
    }
  }
  return defaultEff();
}
export const getEffectiveStats = overridable('rpg.getEffectiveStats', getEffectiveStatsImpl);


export function buildItemMap(mod: ModPackage): Map<string, ItemDef> {
  return new Map(mod.items.map((item) => [item.id, item]));
}

export interface LevelUpResult {
  role: RoleInstance;
  levelsGained: number;
  learnedSkillNames: string[];
  craftedItems: Array<{ itemId: string; count: number; costItemId?: string; costCount?: number }>;
  logs: string[];
}

/**
 * Calculates the cultivation EXP needed for the next manual step (matches `applyExpAndLevelUpImpl`).
 * MODs with a custom cultivation formula (such as V1 JYX2 `GetFinishedExpForItem`) can override it
 * via `rpg.getManualStepExp` so both progression and UI display stay in lockstep.
 */
export function getManualStepExpNeeded(
  role: Pick<RoleInstance, 'iq' | 'skills'> & Partial<Pick<RoleInstance, 'mpType'>>,
  manual: Pick<ItemDef, 'expNeeded' | 'teachesSkillId'> & Partial<Pick<ItemDef, 'setsMpType'>>,
  hooks?: CoreHookInvoker | null
): number {
  const iqFactor = Math.max(1, 7 - Math.floor(role.iq / 15));
  const baseNeed = Math.max(1, manual.expNeeded);
  const existingSkill = manual.teachesSkillId
    ? role.skills.find((s) => s.skillId === manual.teachesSkillId)
    : undefined;
  if (
    existingSkill &&
    existingSkill.level >= getModRules().maxSkillLevel &&
    manual.setsMpType &&
    role.mpType !== manual.setsMpType
  ) {
    return baseNeed;
  }
  const curLv = existingSkill ? existingSkill.level : 0;
  const defaultNeed = Math.max(
    baseNeed,
    Math.round(baseNeed * (manual.expNeeded >= 50 ? 1 + curLv * 0.5 : iqFactor * (1 + curLv * 0.5)))
  );
  if (hooks?.hasHook('rpg.getManualStepExp')) {
    const out = Math.floor(
      Number(
        hooks.invokeHookSync(
          'rpg.getManualStepExp',
          { role: role as RoleInstance, manual: manual as ItemDef },
          () => defaultNeed
        )
      )
    );
    if (Number.isFinite(out) && out > 0) return out;
  }
  return defaultNeed;
}

/** True when a manual's taught martial art is already at max level and no inner-force harmony step remains. */
export function isManualSkillMaxed(
  role: Pick<RoleInstance, 'skills' | 'mpType'>,
  manual: Pick<ItemDef, 'teachesSkillId' | 'setsMpType'>
): boolean {
  if (!manual.teachesSkillId) return false;
  const existingSkill = role.skills.find((s) => s.skillId === manual.teachesSkillId);
  if (!existingSkill || existingSkill.level < getModRules().maxSkillLevel) return false;
  if (manual.setsMpType && role.mpType !== manual.setsMpType) return false;
  return true;
}

/**
 * Calculates the crafting EXP needed before a manual attempts `makeItems` alchemy.
 */
export function getManualMakeExpNeeded(
  role: Pick<RoleInstance, 'iq'>,
  manual: Pick<ItemDef, 'expForMakeItem'>
): number {
  const iqFactor = Math.max(1, 7 - Math.floor(role.iq / 15));
  return iqFactor * (manual.expForMakeItem ?? 0);
}

/**
 * Applies crafted items to inventory (consuming material cost first) and returns a single log per
 * item actually crafted so battle and non-battle EXP flows behave identically without duplicate logs.
 */
export function applyCraftedItemsToInventory(
  inventory: InventoryEntry[],
  craftedItems: Array<{ itemId: string; count: number; costItemId?: string; costCount?: number }>,
  roleName: string,
  mod: Pick<ModPackage, 'items'>
): { inventory: InventoryEntry[]; logs: string[] } {
  let nextInventory = inventory;
  const logs: string[] = [];
  for (const ci of craftedItems) {
    if (ci.costItemId && ci.costCount) {
      const paid = removeInventoryItem(nextInventory, ci.costItemId, ci.costCount);
      if (!paid.ok) continue;
      nextInventory = paid.inventory;
    }
    nextInventory = addInventoryItem(nextInventory, ci.itemId, ci.count);
    const craftedDef = mod.items.find((i) => i.id === ci.itemId);
    logs.push(
      t('{name} 炼制出【{craftedName}】 × {outCount}！', {
        name: tMod(roleName),
        craftedName: craftedDef?.name ? tMod(craftedDef.name) : ci.itemId,
        outCount: ci.count,
      })
    );
  }
  return { inventory: nextInventory, logs };
}

function applyExpAndLevelUpImpl(
  role: RoleInstance,
  expGain: number,
  mod: ModPackage,
  inventory: InventoryEntry[] = [],
  hooks?: CoreHookInvoker | null
): LevelUpResult {
  let next: RoleInstance = {
    ...role,
    expForMakeItem: role.expForMakeItem ?? 0,
    skills: role.skills.map((s) => ({ ...s })),
  };
  const itemsById = buildItemMap(mod);
  const skillsById = new Map(mod.skills.map((s) => [s.id, s]));
  const logs: string[] = [];
  const learnedSkillNames: string[] = [];
  const craftedItems: Array<{ itemId: string; count: number; costItemId?: string; costCount?: number }> = [];
  let levelsGained = 0;

  next.exp += Math.max(0, expGain);
  const maxIterations = 120;
  let guard = 0;
  while (guard++ < maxIterations) {
    const maxLevel = hooks?.hasHook('rpg.getMaxLevel')
      ? Math.max(1, Math.floor(Number(hooks.invokeHookSync('rpg.getMaxLevel', { role: next }, () => getModRules().defaultMaxLevel)) || getModRules().defaultMaxLevel))
      : getModRules().defaultMaxLevel;
    const needed = expNeededForLevel(next.level, next, hooks);
    const canUp = hooks?.hasHook('rpg.canLevelUp')
      ? Boolean(
          hooks.invokeHookSync(
            'rpg.canLevelUp',
            { role: next, maxLevel, expNeeded: needed },
            (c) => Number((c.role as RoleInstance).level) < Number(c.maxLevel) && Number((c.role as RoleInstance).exp) >= Number(c.expNeeded)
          )
        )
      : next.level < maxLevel && next.exp >= needed;
    if (!canUp) break;

    const defaultLevelUp = (cur: RoleInstance, expNeed: number) => {
      const leveled: RoleInstance = {
        ...cur,
        skills: cur.skills.map((s) => ({ ...s })),
      };
      leveled.exp = Math.max(0, leveled.exp - expNeed);
      leveled.level += 1;
      const rules = getModRules();
      const caps = rules.attrCaps;
      /** Unity `Random.Range(0, n)` for ints: 0..n-1. */
      const roll = (n: number) => Math.floor(Math.random() * Math.max(1, n));
      let hpGain: number;
      let mpGain: number;
      let statGain: number;
      if (rules.levelUpFormula === 'jyx2') {
        // 1:1 jyx2 RoleInstance.LevelUp
        hpGain = (leveled.hpInc + roll(3)) * 3;
        statGain = roll(Math.floor((leveled.iq - 10) / 20) + 2) + 1;
        mpGain = (9 - statGain) * 4;
      } else {
        hpGain = leveled.hpInc + Math.floor(leveled.level * 0.5);
        mpGain = Math.max(6, Math.floor(leveled.iq * 0.14) + 5);
        statGain = 2;
      }
      leveled.maxHp = Math.min(caps.maxHp, leveled.maxHp + hpGain);
      leveled.maxMp = Math.min(caps.maxMp, leveled.maxMp + mpGain);
      leveled.hp = leveled.maxHp;
      leveled.mp = leveled.maxMp;
      leveled.tili = Math.max(leveled.tili, getRoleMaxTili(leveled, hooks));
      leveled.hurt = 0;
      leveled.poison = 0;
      leveled.attack = Math.min(caps.attack, leveled.attack + statGain);
      leveled.defence = Math.min(caps.defence, leveled.defence + statGain);
      leveled.qinggong = Math.min(caps.qinggong, leveled.qinggong + statGain);
      // jyx2 checkUp(v, 20, 3): trained medical / poison / weapon skills grow by 0–2.
      for (const k of ['heal', 'dePoison', 'usePoison', 'quanzhang', 'yujian', 'shuadao', 'anqi'] as const) {
        if (leveled[k] >= 20) leveled[k] = Math.min(caps[k], leveled[k] + roll(3));
      }
      return {
        role: leveled,
        logs: [t('{name} 升至 {level} 级！（生命+{hpGain} 内力+{mpGain}）', { name: tMod(leveled.name), level: leveled.level, hpGain, mpGain })],
      };
    };

    if (hooks?.hasHook('rpg.onLevelUp')) {
      const lvOut = hooks.invokeHookSync(
        'rpg.onLevelUp',
        { role: next, expNeeded: needed },
        (ctx) => defaultLevelUp(normalizeRoleFromHook(ctx.role, next), Number(ctx.expNeeded) || needed)
      ) as { role?: RoleInstance; logs?: unknown } | null;
      const prevLevel = next.level;
      next = normalizeRoleFromHook(lvOut?.role, next);
      if (next.level <= prevLevel) {
        next.level = prevLevel + 1;
      }
      if (hooks.hasHook('rpg.limitAttrs')) {
        next = limitRoleAttrs(next, true, hooks);
      }
      const stepLogs = toLuaArray<string>(lvOut?.logs).map(String);
      if (stepLogs.length > 0) logs.push(...stepLogs);
      else logs.push(t('{name} 升至 {level} 级！', { name: tMod(next.name), level: next.level }));
    } else {
      const lvRes = defaultLevelUp(next, needed);
      next = hooks?.hasHook('rpg.limitAttrs') ? limitRoleAttrs(lvRes.role, true, hooks) : lvRes.role;
      logs.push(...lvRes.logs);
    }
    levelsGained += 1;
  }

  // Advance cultivation manual if equipped (1:1 jyx2 while loop + LianZhiItem crafting)
  if (next.xiulianItemId && expGain > 0) {
    const manual = itemsById.get(next.xiulianItemId);
    if (manual && manual.type === 'manual') {
      const gained = Math.max(1, Math.round(expGain * 0.8));
      next.expForItem += gained;
      next.expForMakeItem += gained;

      const iqFactor = Math.max(1, 7 - Math.floor(next.iq / 15));
      while (true) {
        const existingSkill = manual.teachesSkillId
          ? next.skills.find((s) => s.skillId === manual.teachesSkillId)
          : undefined;
        if (existingSkill && existingSkill.level >= getModRules().maxSkillLevel) {
          if (manual.setsMpType && next.mpType !== manual.setsMpType) {
            const needHarmonize = getManualStepExpNeeded(next, manual, hooks);
            if (next.expForItem < needHarmonize) break;
            next.expForItem -= needHarmonize;
            next.mpType = manual.setsMpType;
            if (manual.setsMpType === 'harmony') {
              logs.push(t('{name} 内力已调和！', { name: tMod(next.name) }));
            }
          }
          next.xiulianItemId = undefined;
          break;
        }
        const stepNeed = getManualStepExpNeeded(next, manual, hooks);
        if (next.expForItem < stepNeed) break;

        next.expForItem -= stepNeed;
        next.maxHp += manual.maxHp;
        next.maxMp += manual.maxMp;
        next.attack += manual.attack;
        next.defence += manual.defence;
        next.qinggong += manual.qinggong;
        next.heal += manual.healGain ?? 0;
        next.usePoison += manual.usePoisonGain ?? 0;
        next.dePoison += manual.dePoisonGain ?? 0;
        next.antiPoison += manual.antiPoisonGain ?? 0;
        next.attackPoison += manual.poisonAttack ?? 0;
        next.quanzhang += manual.quanzhangGain ?? 0;
        next.yujian += manual.yujianGain ?? 0;
        next.shuadao += manual.shuadaoGain ?? 0;
        next.qimen += manual.qimenGain ?? 0;
        next.anqi += manual.anqiGain ?? 0;
        next.wuxuechangshi += manual.wuxueGain ?? 0;
        next.pinde += manual.pindeGain ?? 0;
        if (manual.grantsZuoyouhubo) next.zuoyouhubo = true;
        if (manual.setsMpType) {
          const prevMpType = next.mpType;
          next.mpType = manual.setsMpType;
          if (prevMpType !== manual.setsMpType && manual.setsMpType === 'harmony') {
            logs.push(t('{name} 内力已调和！', { name: tMod(next.name) }));
          }
        }
        next.hp += manual.maxHp;
        next.mp += manual.maxMp;
        next = limitRoleAttrs(next, true, hooks);

        if (manual.teachesSkillId) {
          const skillDef = skillsById.get(manual.teachesSkillId);
          const learned = learnMagicOnRole(next, manual.teachesSkillId, {
            source: 'manual',
            hooks,
            itemId: manual.id,
          });
          if (!learned.ok) {
            if (learned.reason) logs.push(learned.reason);
            next.xiulianItemId = undefined;
            break;
          }
          next = learned.role;
          const targetSk = next.skills.find((s) => s.skillId === manual.teachesSkillId);
          if (existingSkill) {
            if (targetSk) {
              logs.push(
                learned.log ??
                  t('{name} 研习《{name2}》有成，【{teachesSkillId}】升至 {level} 重！', { name: tMod(next.name), name2: tMod(manual.name), teachesSkillId: skillDef?.name ? tMod(skillDef.name) : manual.teachesSkillId, level: targetSk.level })
              );
            }
            if (!targetSk || targetSk.level >= getModRules().maxSkillLevel) {
              next.xiulianItemId = undefined;
              break;
            }
          } else {
            const sName = skillDef?.name ?? manual.teachesSkillId;
            learnedSkillNames.push(sName);
            logs.push(learned.log ?? t('{name} 习得新武学【{sName}】！', { name: tMod(next.name), sName: tMod(sName) }));
          }
        } else {
          // Match original JYX2 RoleInstance.UseItem: clear overflow exp after completing a skill-less manual.
          next.expForItem = 0;
          logs.push(t('{name} 修炼《{name2}》圆满，功力大增！', { name: tMod(next.name), name2: tMod(manual.name) }));
          break;
        }
      }

      // LianZhiItem (alchemy / crafting from manual)
      const defaultCraft = (curRole: RoleInstance) => {
        const outCrafted: Array<{ itemId: string; count: number; costItemId?: string; costCount?: number }> = [];
        const outLogs: string[] = [];
        const updated: RoleInstance = { ...curRole, skills: curRole.skills.map((s) => ({ ...s })) };
        if (manual.makeItems?.length && manual.needMaterialId && manual.expForMakeItem) {
          const makeNeed = iqFactor * manual.expForMakeItem;
          const costEntry = inventory.find((e) => e.itemId === manual.needMaterialId);
          // Filter affordable recipes first so having enough material for lower-cost recipes always crafts.
          const affordable = costEntry
            ? manual.makeItems.filter((mk) => costEntry.count >= mk.count)
            : [];
          if (updated.expForMakeItem >= makeNeed) {
            if (affordable.length > 0) {
              const pick = affordable[Math.floor(Math.random() * affordable.length)];
              const hasOut = inventory.some((e) => e.itemId === pick.itemId && e.count > 0);
              const outCount = hasOut ? 1 : 1 + Math.floor(Math.random() * 3);
              outCrafted.push({
                itemId: pick.itemId,
                count: outCount,
                costItemId: manual.needMaterialId,
                costCount: pick.count,
              });
              updated.expForMakeItem = 0;
            } else {
              const minCost = Math.min(...manual.makeItems.map((mk) => mk.count));
              const materialDef = itemsById.get(manual.needMaterialId);
              const materialName = materialDef?.name ? tMod(materialDef.name) : manual.needMaterialId;
              outLogs.push(
                t('{name} 研习《{manualName}》已可炼物，但【{materialName}】不足（至少需 {minCost} 份）！', {
                  name: tMod(updated.name),
                  manualName: tMod(manual.name),
                  materialName,
                  minCost,
                })
              );
            }
          }
        }
        // Log is emitted once by applyCraftedItemsToInventory after materials are actually paid.
        return { role: updated, craftedItems: outCrafted, logs: outLogs };
      };

      if (hooks?.hasHook('rpg.onCraftItem')) {
        const cOut = hooks.invokeHookSync(
          'rpg.onCraftItem',
          { role: next, manual, inventory },
          (ctx) => defaultCraft(normalizeRoleFromHook(ctx.role, next))
        ) as { role?: RoleInstance; craftedItems?: unknown; logs?: unknown } | null;
        next = normalizeRoleFromHook(cOut?.role, next);
        const itemsArr = toLuaArray<{ itemId: string; count: number; costItemId?: string; costCount?: number }>(
          cOut?.craftedItems
        );
        for (const ci of itemsArr) {
          if (ci && ci.itemId && Number(ci.count) > 0) {
            craftedItems.push({
              itemId: String(ci.itemId),
              count: Math.trunc(Number(ci.count)),
              costItemId: ci.costItemId ? String(ci.costItemId) : undefined,
              costCount: ci.costCount ? Math.trunc(Number(ci.costCount)) : undefined,
            });
          }
        }
        logs.push(...toLuaArray<string>(cOut?.logs).map(String));
      } else {
        const cRes = defaultCraft(next);
        next = cRes.role;
        craftedItems.push(...cRes.craftedItems);
        logs.push(...cRes.logs);
      }
    }
  }

  return { role: next, levelsGained, learnedSkillNames, craftedItems, logs };
}
export const applyExpAndLevelUp = overridable('rpg.applyExpAndLevelUp', applyExpAndLevelUpImpl);


const STAT_LABEL_ZH: Record<string, string> = {
  maxMp: '最大内力',
  attack: '攻击力',
  qinggong: '轻功',
  usePoison: '用毒',
  heal: '医疗',
  dePoison: '解毒',
  quanzhang: '拳掌',
  yujian: '御剑',
  shuadao: '耍刀',
  qimen: '特殊兵器',
  anqi: '暗器',
  iq: '资质',
};

const CONDITION_BASE_ONLY_STATS = new Set(['attack', 'qinggong', 'iq']);

function canUseItemImpl(
  role: RoleInstance,
  item: ItemDef,
  hooks?: CoreHookInvoker | null,
  itemsById?: Map<string, ItemDef>
): { ok: boolean; needsCastration?: boolean; reason?: string } {
  const defaultCheck = (): { ok: boolean; needsCastration?: boolean; reason?: string } => {
    const eff = itemsById ? getEffectiveStats(role, itemsById, hooks) : null;
    const readConditionStat = (key: string): number => {
      if (eff && !CONDITION_BASE_ONLY_STATS.has(key) && key in eff) {
        return Number((eff as unknown as Record<string, unknown>)[key] ?? 0);
      }
      return Number((role as Record<string, unknown>)[key] ?? 0);
    };
    let needsCastration = false;
    if (item.type === 'quest' || item.type === 'hidden_weapon') {
      return { ok: false, reason: t('该物品无法直接装备或修炼') };
    }
    if (!matchesNeedSexual(role.sex, item.needSexual)) {
      return { ok: false, reason: t('性别不符，无法使用') };
    }
    if (item.type === 'consumable') return { ok: true };

    if (item.type === 'manual') {
      if (
        item.teachesSkillId &&
        role.skills.some((s) => s.skillId === item.teachesSkillId)
      ) {
        return { ok: true };
      }
      if (item.onlySuitableRoleId && item.onlySuitableRoleId !== role.characterId) {
        return { ok: false, reason: t('此秘籍仅限特定人物修炼') };
      }
      if (item.needCastration) {
        const kind = sexKind(role.sex);
        if (kind === 'female') {
          return { ok: false, reason: t('女性角色无法修炼此神功') };
        }
        // Reported only once every other requirement below is met.
        needsCastration = kind === 'male';
      }
      if (
        item.needMpType &&
        item.needMpType !== 'harmony' &&
        role.mpType !== 'harmony' &&
        role.mpType !== item.needMpType
      ) {
        return {
          ok: false,
          reason: t('内力属性不合（需{val}性内力）', { val: item.needMpType === 'yin' ? t('阴') : t('阳') }),
        };
      }
      const maxSkillCount = getModRules().maxSkillCount;
      if (item.teachesSkillId && role.skills.length >= maxSkillCount) {
        return { ok: false, reason: t('已学武学已达上限（{max}种）', { max: maxSkillCount }) };
      }
    }

    if (item.requiredStat) {
      const val = readConditionStat(item.requiredStat.stat);
      if (val < item.requiredStat.min) {
        return {
          ok: false,
          reason: t('需要 {stat} ≥ {min}（当前 {val}）', {
            stat: STAT_LABEL_ZH[item.requiredStat.stat] ? t(STAT_LABEL_ZH[item.requiredStat.stat]) : item.requiredStat.stat,
            min: item.requiredStat.min,
            val,
          }),
        };
      }
    }

    if (item.conditions) {
      for (const [statKey, need] of Object.entries(item.conditions)) {
        const curVal = readConditionStat(statKey);
        const label = STAT_LABEL_ZH[statKey] ? t(STAT_LABEL_ZH[statKey]) : statKey;
        if (need > 0 && curVal < need) {
          return { ok: false, reason: t('需要 {label} ≥ {need}（当前 {curVal}）', { label, need, curVal }) };
        }
        if (need < 0 && curVal > -need) {
          return { ok: false, reason: t('需要 {label} ≤ {val}（当前 {curVal}）', { label, val: -need, curVal }) };
        }
      }
    }

    return needsCastration ? { ok: true, needsCastration: true } : { ok: true };
  };

  if (hooks?.hasHook('rpg.canUseItem')) {
    const out = hooks.invokeHookSync('rpg.canUseItem', { role, item }, () => defaultCheck());
    if (typeof out === 'boolean') return { ok: out };
    if (out && typeof out === 'object') {
      const o = out as { ok?: boolean; needsCastration?: boolean; reason?: string };
      return {
        ok: Boolean(o.ok),
        ...(o.needsCastration ? { needsCastration: true } : {}),
        ...(o.reason ? { reason: String(o.reason) } : {}),
      };
    }
  }
  return defaultCheck();
}
export const canUseItem = overridable('rpg.canUseItem', canUseItemImpl);


export function canCultivateManual(
  role: RoleInstance,
  item: ItemDef,
  hooks?: CoreHookInvoker | null,
  itemsById?: Map<string, ItemDef>
): { ok: boolean; needsCastration?: boolean; reason?: string } {
  if (item.type !== 'manual') {
    return { ok: false, reason: t('该物品并非武功秘籍') };
  }
  return canUseItem(role, item, hooks, itemsById);
}

function useItemOnRoleImpl(
  role: RoleInstance,
  item: ItemDef,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null,
  inBattle = false
): { ok: boolean; role: RoleInstance; consumed: boolean; message: string; afterScript?: string } {
  const defaultUse = (): {
    ok: boolean;
    role: RoleInstance;
    consumed: boolean;
    message: string;
    afterScript?: string;
  } => {
    const itemsById = buildItemMap(mod);
    if (item.type === 'weapon' || item.type === 'armor') {
      const isEquip =
        item.type === 'weapon' ? role.weaponId !== item.id : role.armorId !== item.id;
      if (isEquip) {
        const check = canUseItem(role, item, hooks, itemsById);
        if (!check.ok) {
          return {
            ok: false,
            role,
            consumed: false,
            message: check.reason ?? t('条件不足'),
          };
        }
      }
    }
    if (item.type === 'weapon') {
      const unequipping = role.weaponId === item.id;
      if (unequipping) {
        hooks?.emitHookSync('rpg.onUnequipItem', { role, item, slot: 'weapon' });
      } else if (role.weaponId) {
        const prev = itemsById.get(role.weaponId);
        if (prev) hooks?.emitHookSync('rpg.onUnequipItem', { role, item: prev, slot: 'weapon' });
      }
      const nextRole: RoleInstance = { ...role, weaponId: unequipping ? undefined : item.id };
      const nextEff = getEffectiveStats(nextRole, itemsById, hooks);
      nextRole.hp = Math.min(nextRole.hp, Math.max(1, nextEff.maxHp));
      nextRole.mp = Math.min(nextRole.mp, Math.max(0, nextEff.maxMp));
      return {
        ok: true,
        role: nextRole,
        consumed: false,
        message: unequipping
          ? t('{name} 卸下了【{name2}】', { name: tMod(role.name), name2: tMod(item.name) })
          : t('{name} 装备了武器【{name2}】', { name: tMod(role.name), name2: tMod(item.name) }),
      };
    }
    if (item.type === 'armor') {
      const unequipping = role.armorId === item.id;
      if (unequipping) {
        hooks?.emitHookSync('rpg.onUnequipItem', { role, item, slot: 'armor' });
      } else if (role.armorId) {
        const prev = itemsById.get(role.armorId);
        if (prev) hooks?.emitHookSync('rpg.onUnequipItem', { role, item: prev, slot: 'armor' });
      }
      const nextRole: RoleInstance = { ...role, armorId: unequipping ? undefined : item.id };
      const nextEff = getEffectiveStats(nextRole, itemsById, hooks);
      nextRole.hp = Math.min(nextRole.hp, Math.max(1, nextEff.maxHp));
      nextRole.mp = Math.min(nextRole.mp, Math.max(0, nextEff.maxMp));
      return {
        ok: true,
        role: nextRole,
        consumed: false,
        message: unequipping
          ? t('{name} 卸下了【{name2}】', { name: tMod(role.name), name2: tMod(item.name) })
          : t('{name} 穿戴了防具【{name2}】', { name: tMod(role.name), name2: tMod(item.name) }),
      };
    }
    if (item.type === 'manual') {
      const unequipping = role.xiulianItemId === item.id;
      if (!unequipping) {
        const check = canCultivateManual(role, item, hooks, itemsById);
        if (!check.ok) {
          return {
            ok: false,
            role,
            consumed: false,
            message: check.reason ?? t('条件不足'),
          };
        }
        if (role.xiulianItemId) {
          const prev = itemsById.get(role.xiulianItemId);
          if (prev) hooks?.emitHookSync('rpg.onUnequipItem', { role, item: prev, slot: 'manual' });
        }
      } else {
        hooks?.emitHookSync('rpg.onUnequipItem', { role, item, slot: 'manual' });
      }
      return {
        ok: true,
        role: {
          ...role,
          xiulianItemId: unequipping ? undefined : item.id,
          expForItem: 0,
          expForMakeItem: 0,
        },
        consumed: false,
        message: unequipping
          ? t('{name} 停止修炼《{name2}》', { name: tMod(role.name), name2: tMod(item.name) })
          : t('{name} 开始研习《{name2}》', { name: tMod(role.name), name2: tMod(item.name) }),
      };
    }
    if (item.type !== 'consumable') {
      return {
        ok: false,
        role,
        consumed: false,
        message: t('【{name}】无法直接使用', { name: tMod(item.name) }),
      };
    }

    const eff = getEffectiveStats(role, itemsById, hooks);
    let next: RoleInstance = { ...role, skills: role.skills.map((s) => ({ ...s })) };
    next.maxHp += item.maxHp;
    next.maxMp += item.maxMp;
    next.attack += item.attack;
    next.defence += item.defence;
    next.qinggong += item.qinggong;
    next.heal += item.healGain ?? 0;
    next.usePoison += item.usePoisonGain ?? 0;
    next.dePoison += item.dePoisonGain ?? 0;
    next.antiPoison += item.antiPoisonGain ?? 0;
    next.attackPoison += item.poisonAttack ?? 0;
    next.quanzhang += item.quanzhangGain ?? 0;
    next.yujian += item.yujianGain ?? 0;
    next.shuadao += item.shuadaoGain ?? 0;
    next.qimen += item.qimenGain ?? 0;
    next.anqi += item.anqiGain ?? 0;
    next.wuxuechangshi += item.wuxueGain ?? 0;
    next.pinde += item.pindeGain ?? 0;
    if (item.grantsZuoyouhubo) next.zuoyouhubo = true;
    if (item.setsMpType) next.mpType = item.setsMpType;

    const capHp = eff.maxHp + item.maxHp;
    const capMp = eff.maxMp + item.maxMp;
    next.hurt = Math.max(0, next.hurt - item.hurtRestore);
    next.poison = Math.max(0, next.poison - item.poisonRestore);
    next.hp = Math.min(capHp, next.hp + item.hpRestore);
    next.mp = Math.min(capMp, next.mp + item.mpRestore);
    next.tili = Math.min(Math.max(next.tili, getRoleMaxTili(next, hooks)), next.tili + item.tiliRestore);
    next = limitRoleAttrs(next, true, hooks, { maxHp: capHp, maxMp: capMp });

    return {
      ok: true,
      role: next,
      consumed: item.consumable,
      message: t('{name} 服用了【{name2}】', { name: tMod(role.name), name2: tMod(item.name) }),
    };
  };

  if (hooks?.hasHook('rpg.onUseItem')) {
    const out = hooks.invokeHookSync(
      'rpg.onUseItem',
      { role, item, inBattle },
      () => defaultUse()
    ) as {
      ok?: boolean;
      role?: RoleInstance;
      consumed?: boolean;
      message?: string;
      afterScript?: string;
    } | null;
    if (out && typeof out === 'object') {
      return {
        ok: Boolean(out.ok),
        role: normalizeRoleFromHook(out.role, role),
        consumed: Boolean(out.consumed),
        message: typeof out.message === 'string' ? out.message : t('{name} 使用了【{name2}】', { name: tMod(role.name), name2: tMod(item.name) }),
        ...(typeof out.afterScript === 'string' && out.afterScript ? { afterScript: out.afterScript } : {}),
      };
    }
  }
  return defaultUse();
}
export const useItemOnRole = overridable('rpg.useItemOnRole', useItemOnRoleImpl);


export interface SupportEffectDelta {
  hp: number;
  hurt: number;
  poison: number;
  mp: number;
  tili: number;
}

export interface SupportEffectContext {
  mode: 'heal' | 'depoison' | 'use_poison';
  inBattle: boolean;
  isEstimate?: boolean;
  caster: RoleInstance;
  target: RoleInstance;
  state?: unknown;
  casterUnit?: unknown;
  targetUnit?: unknown;
}

/**
 * The change a heal / detox / poison action makes, as the MOD's `battle.calcSupportEffect` hook
 * decides it (the engine's `base` otherwise). Values are integer deltas; `tili` is a cost ≥ 0.
 */
export function resolveSupportEffect(
  ctx: SupportEffectContext,
  base: SupportEffectDelta,
  hooks?: CoreHookInvoker | null
): SupportEffectDelta & { popupText?: string; logs: string[] } {
  if (!hooks?.hasHook('battle.calcSupportEffect')) return { ...base, logs: [] };
  const out = hooks.invokeHookSync('battle.calcSupportEffect', { ...ctx, base: { ...base } }, () => ({}));
  if (!out || typeof out !== 'object') return { ...base, logs: [] };
  const o = out as Partial<SupportEffectDelta> & { popupText?: unknown; logs?: unknown };
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : d);
  return {
    hp: num(o.hp, base.hp),
    hurt: num(o.hurt, base.hurt),
    poison: num(o.poison, base.poison),
    mp: num(o.mp, base.mp),
    tili: Math.max(0, num(o.tili, base.tili)),
    popupText: typeof o.popupText === 'string' && o.popupText ? o.popupText : undefined,
    logs: o.logs ? toLuaArray<string>(o.logs).map(String) : [],
  };
}

/** Applies a support delta to a role, clamped to its limits. */
export function applySupportDelta(role: RoleInstance, d: SupportEffectDelta, maxHp: number): void {
  const caps = getModRules().attrCaps;
  role.hp = Math.max(0, Math.min(maxHp, role.hp + d.hp));
  role.hurt = Math.max(0, Math.min(caps.hurt, role.hurt + d.hurt));
  role.poison = Math.max(0, Math.min(caps.poison, role.poison + d.poison));
  role.mp = Math.max(0, Math.min(role.maxMp, role.mp + d.mp));
}

export interface OutOfBattleSupportEval {
  usable: boolean;
  urgency: number;
  reason?: string;
  effect: SupportEffectDelta & { popupText?: string; logs: string[] };
}

/**
 * Evaluates whether `healer` can meaningfully heal or depoison `target` (for out-of-battle UI
 * auto-selection, skipping full-HP/unpoisoned/untreatable allies, and honoring MOD hooks).
 */
export function evaluateOutOfBattleSupport(
  mode: 'heal' | 'depoison',
  healer: RoleInstance,
  target: RoleInstance,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null,
  inBattle = false,
  opts?: { isEstimate?: boolean; state?: unknown; casterUnit?: unknown; targetUnit?: unknown }
): OutOfBattleSupportEval {
  const itemsById = buildItemMap(mod);
  const healerEff = getEffectiveStats(healer, itemsById, hooks);
  const eff = getEffectiveStats(target, itemsById, hooks);
  if (mode === 'heal') {
    const empty: SupportEffectDelta & { popupText?: string; logs: string[] } = {
      hp: 0,
      hurt: 0,
      poison: 0,
      mp: 0,
      tili: 0,
      logs: [],
    };
    if (target.hp >= eff.maxHp && target.hurt <= 0) {
      return { usable: false, urgency: 0, reason: t('生命已满'), effect: empty };
    }
    const amount = Math.max(15, Math.round(healerEff.heal * 1.4));
    const defaultHp = Math.min(eff.maxHp, target.hp + amount) - target.hp;
    const defaultHurt = -Math.min(target.hurt, Math.floor(healerEff.heal / 3));
    const effect = resolveSupportEffect(
      {
        mode: 'heal',
        inBattle,
        isEstimate: opts?.isEstimate,
        caster: healer,
        target,
        state: opts?.state,
        casterUnit: opts?.casterUnit,
        targetUnit: opts?.targetUnit,
      },
      { hp: defaultHp, hurt: defaultHurt, poison: 0, mp: 0, tili: defaultHp > 0 || defaultHurt < 0 ? 2 : 0 },
      hooks
    );
    if (effect.hp <= 0 && effect.hurt >= 0) {
      return {
        usable: false,
        urgency: 0,
        reason: effect.popupText ? tMod(effect.popupText) : t('无法医疗'),
        effect,
      };
    }
    const missingHp = Math.max(0, eff.maxHp - target.hp);
    const urgency = (missingHp / Math.max(1, eff.maxHp)) * 1000 + target.hurt * 10 + missingHp * 0.01;
    return { usable: true, urgency, effect };
  }

  const empty: SupportEffectDelta & { popupText?: string; logs: string[] } = {
    hp: 0,
    hurt: 0,
    poison: 0,
    mp: 0,
    tili: 0,
    logs: [],
  };
  if (target.poison <= 0) {
    return { usable: false, urgency: 0, reason: t('未中毒'), effect: empty };
  }
  const detox = Math.min(target.poison, Math.max(15, Math.floor(healerEff.dePoison * 0.8)));
  const effect = resolveSupportEffect(
    {
      mode: 'depoison',
      inBattle,
      isEstimate: opts?.isEstimate,
      caster: healer,
      target,
      state: opts?.state,
      casterUnit: opts?.casterUnit,
      targetUnit: opts?.targetUnit,
    },
    { hp: 0, hurt: 0, poison: -detox, mp: 0, tili: detox > 0 ? 2 : 0 },
    hooks
  );
  if (effect.poison >= 0) {
    return {
      usable: false,
      urgency: 0,
      reason: effect.popupText ? tMod(effect.popupText) : t('无法解毒'),
      effect,
    };
  }
  return { usable: true, urgency: target.poison, effect };
}

export function healAllyOutOfBattle(
  healer: RoleInstance,
  target: RoleInstance,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): { ok: boolean; healer: RoleInstance; target: RoleInstance; message: string } {
  const itemsById = buildItemMap(mod);
  const healerEff = getEffectiveStats(healer, itemsById, hooks);
  if (healerEff.heal < 20) {
    return { ok: false, healer, target, message: t('{name} 医疗不足 20', { name: tMod(healer.name) }) };
  }
  if (healer.tili < 50) {
    return { ok: false, healer, target, message: t('{name} 体力不足（需≥50）', { name: tMod(healer.name) }) };
  }
  const ev = evaluateOutOfBattleSupport('heal', healer, target, mod, hooks, false);
  if (!ev.usable) {
    return { ok: false, healer, target, message: ev.reason ?? t('无法医疗') };
  }
  const eff = getEffectiveStats(target, itemsById, hooks);
  const nextTarget = { ...target };
  applySupportDelta(nextTarget, ev.effect, eff.maxHp);
  const nextHealer = { ...healer, tili: Math.max(0, healer.tili - ev.effect.tili) };
  return {
    ok: true,
    healer: nextHealer,
    target: nextTarget,
    message: t('{name} 为 {name2} 医疗，恢复 {hp} 点生命', { name: tMod(healer.name), name2: tMod(target.name), hp: nextTarget.hp - target.hp }),
  };
}

export function depoisonAllyOutOfBattle(
  healer: RoleInstance,
  target: RoleInstance,
  hooks?: CoreHookInvoker | null,
  mod?: ModPackage
): { ok: boolean; healer: RoleInstance; target: RoleInstance; message: string } {
  const itemsById = mod ? buildItemMap(mod) : null;
  const healerDePoison = itemsById
    ? getEffectiveStats(healer, itemsById, hooks).dePoison
    : healer.dePoison;
  if (healerDePoison < 20) {
    return { ok: false, healer, target, message: t('{name} 解毒不足 20', { name: tMod(healer.name) }) };
  }
  if (healer.tili < 10) {
    return { ok: false, healer, target, message: t('{name} 体力不足', { name: tMod(healer.name) }) };
  }
  if (mod) {
    const ev = evaluateOutOfBattleSupport('depoison', healer, target, mod, hooks, false);
    if (!ev.usable) {
      return { ok: false, healer, target, message: ev.reason ?? t('无法解毒') };
    }
    const nextTarget = { ...target };
    applySupportDelta(nextTarget, ev.effect, getEffectiveStats(target, buildItemMap(mod), hooks).maxHp);
    const nextHealer = { ...healer, tili: Math.max(0, healer.tili - ev.effect.tili) };
    return {
      ok: true,
      healer: nextHealer,
      target: nextTarget,
      message: t('{name} 为 {name2} 运功逼毒，中毒降低 {poison}', { name: tMod(healer.name), name2: tMod(target.name), poison: target.poison - nextTarget.poison }),
    };
  }
  const detox = Math.min(target.poison, Math.max(15, Math.floor(healer.dePoison * 0.8)));
  const effect = resolveSupportEffect(
    { mode: 'depoison', inBattle: false, caster: healer, target },
    { hp: 0, hurt: 0, poison: -detox, mp: 0, tili: detox > 0 ? 2 : 0 },
    hooks
  );
  if (target.poison <= 0) {
    return { ok: false, healer, target, message: t('未中毒') };
  }
  if (effect.poison >= 0) {
    return { ok: false, healer, target, message: effect.popupText ? tMod(effect.popupText) : t('无法解毒') };
  }
  const nextTarget = { ...target };
  applySupportDelta(nextTarget, effect, target.maxHp);
  const nextHealer = { ...healer, tili: Math.max(0, healer.tili - effect.tili) };
  return {
    ok: true,
    healer: nextHealer,
    target: nextTarget,
    message: t('{name} 为 {name2} 运功逼毒，中毒降低 {poison}', { name: tMod(healer.name), name2: tMod(target.name), poison: target.poison - nextTarget.poison }),
  };
}

export function addInventoryItem(
  inventory: InventoryEntry[],
  itemId: string,
  count: number
): InventoryEntry[] {
  if (count <= 0) return inventory;
  const copy = inventory.map((entry) => ({ ...entry }));
  const found = copy.find((e) => e.itemId === itemId);
  if (found) {
    found.count += count;
  } else {
    copy.push({ itemId, count });
  }
  return copy;
}

export function removeInventoryItem(
  inventory: InventoryEntry[],
  itemId: string,
  count: number
): { ok: boolean; inventory: InventoryEntry[] } {
  const found = inventory.find((e) => e.itemId === itemId);
  if (!found || found.count < count) {
    return { ok: false, inventory };
  }
  const next = inventory
    .map((e) => (e.itemId === itemId ? { ...e, count: e.count - count } : { ...e }))
    .filter((e) => e.count > 0);
  return { ok: true, inventory: next };
}

function restPartyImpl(
  party: RoleInstance[],
  mod: ModPackage,
  mode: 'rest' | 'restFight' | 'restTeam' = 'rest',
  hooks?: CoreHookInvoker | null
): RoleInstance[] {
  const defaultRest = (curParty: RoleInstance[]): RoleInstance[] => {
    const itemsById = buildItemMap(mod);
    return curParty.map((role) => {
      const eff = getEffectiveStats(role, itemsById, hooks);
      const blocked =
        mode === 'rest'
          ? role.hurt >= 33 || role.poison > 0
          : mode === 'restFight'
            ? role.hurt >= 50 || role.poison > 0
            : false;
      if (blocked) {
        // JYX2 leaves a seriously injured or poisoned role unchanged when
        // Rest/RestFight is rejected.  RestTeam is the unconditional path.
        return { ...role };
      }
      return {
        ...role,
        hp: eff.maxHp,
        mp: eff.maxMp,
        tili: 100,
        hurt: 0,
        poison: 0,
      };
    });
  };
  if (hooks?.hasHook('rpg.onRestParty')) {
    const out = hooks.invokeHookSync(
      'rpg.onRestParty',
      { party, mode },
      (ctx) => defaultRest(toLuaArray<RoleInstance>(ctx.party).map((r, i) => normalizeRoleFromHook(r, party[i] ?? r)))
    );
    const arr = toLuaArray<RoleInstance>(out);
    if (arr.length > 0) {
      return arr.map((r, i) => normalizeRoleFromHook(r, party[i] ?? r));
    }
  }
  return defaultRest(party);
}
export const restParty = overridable('rpg.restParty', restPartyImpl);

