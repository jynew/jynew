import type { CharacterDef, ItemDef, ModPackage } from '../schema/modSchema';
import type { InventoryEntry, RoleInstance } from '../schema/saveSchema';

export interface EffectiveStats {
  attack: number;
  defence: number;
  qinggong: number;
  maxHp: number;
  maxMp: number;
  attackPoison: number;
}

export const JYX2_LEVEL_UP_EXP = [
  50, 150, 300, 500, 750, 1050, 1400, 1800, 2250, 2750,
  3850, 5050, 6350, 7750, 9250, 10850, 12550, 14350, 16750, 18250,
  21400, 24700, 28150, 31750, 35500, 39400, 43450, 47650, 52000, 60000,
];

export function expNeededForLevel(level: number): number {
  if (level >= 1 && level <= JYX2_LEVEL_UP_EXP.length) {
    return JYX2_LEVEL_UP_EXP[level - 1];
  }
  return 100 * level + (level - 1) * 40;
}

export function createRoleInstance(def: CharacterDef): RoleInstance {
  return {
    characterId: def.id,
    name: def.name,
    title: def.title,
    portraitId: def.portraitId,
    modelStyle: def.modelStyle,
    sex: def.sex,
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
 * 1:1 authentic jyx2 RandomPropertyComponent stat roller (GameConst.ProItemDic):
 * MaxMp 30-40, Attack 20-30, Qinggong 20-30, Defence 20-30, MaxHp 30-50,
 * Heal/UsePoison/DePoison/Quanzhang/Yujian/Shuadao/Anqi 20-30, IQ 30-100.
 */
export function rollJyx2ProtagonistStats(
  def: CharacterDef,
  customName?: string,
  rng: () => number = Math.random
): RoleInstance {
  const roll = (min: number, max: number) =>
    Math.floor(rng() * (max - min + 1)) + min;
  const role = createRoleInstance(def);
  if (customName && customName.trim()) {
    role.name = customName.trim();
  }
  role.mpType = roll(0, 1) === 0 ? 'yin' : 'yang';
  role.maxMp = roll(30, 40);
  role.mp = role.maxMp;
  role.attack = roll(20, 30);
  role.qinggong = roll(20, 30);
  role.defence = roll(20, 30);
  role.maxHp = roll(30, 50);
  role.hp = role.maxHp;
  role.heal = roll(20, 30);
  role.usePoison = roll(20, 30);
  role.dePoison = roll(20, 30);
  role.quanzhang = roll(20, 30);
  role.yujian = roll(20, 30);
  role.shuadao = roll(20, 30);
  role.anqi = roll(20, 30);
  role.iq = roll(30, 100);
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
  useJyx2Bounds = false
): RoleInstance {
  if (useJyx2Bounds) {
    return rollJyx2ProtagonistStats(def, customName, rng);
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
}

export function getEffectiveStats(
  role: RoleInstance,
  itemsById: Map<string, ItemDef>
): EffectiveStats {
  const weapon = role.weaponId ? itemsById.get(role.weaponId) : undefined;
  const armor = role.armorId ? itemsById.get(role.armorId) : undefined;
  return {
    attack: role.attack + (weapon?.attack ?? 0) + (armor?.attack ?? 0),
    defence: role.defence + (weapon?.defence ?? 0) + (armor?.defence ?? 0),
    qinggong: role.qinggong + (weapon?.qinggong ?? 0) + (armor?.qinggong ?? 0),
    maxHp: role.maxHp + (weapon?.maxHp ?? 0) + (armor?.maxHp ?? 0),
    maxMp: role.maxMp + (weapon?.maxMp ?? 0) + (armor?.maxMp ?? 0),
    attackPoison:
      role.attackPoison +
      (weapon?.poisonAttack ?? 0) +
      (armor?.poisonAttack ?? 0),
  };
}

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

export function applyExpAndLevelUp(
  role: RoleInstance,
  expGain: number,
  mod: ModPackage,
  inventory: InventoryEntry[] = []
): LevelUpResult {
  const next: RoleInstance = {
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
  while (next.exp >= expNeededForLevel(next.level) && next.level < 30) {
    next.exp -= expNeededForLevel(next.level);
    next.level += 1;
    levelsGained += 1;
    const hpGain = next.hpInc + Math.floor(next.level * 0.5);
    const mpGain = Math.max(6, Math.floor(next.iq * 0.14) + 5);
    next.maxHp = Math.min(999, next.maxHp + hpGain);
    next.maxMp = Math.min(999, next.maxMp + mpGain);
    next.hp = next.maxHp;
    next.mp = next.maxMp;
    next.attack = Math.min(100, next.attack + 2);
    next.defence = Math.min(100, next.defence + 2);
    next.qinggong = Math.min(100, next.qinggong + 2);
    logs.push(`${next.name} 升至 ${next.level} 级！（生命+${hpGain} 内力+${mpGain}）`);
  }

  // Advance cultivation manual if equipped (1:1 jyx2 while loop + LianZhiItem crafting)
  if (next.xiulianItemId && expGain > 0) {
    const manual = itemsById.get(next.xiulianItemId);
    if (manual && manual.type === 'manual') {
      const gained = Math.max(1, Math.round(expGain * 0.8));
      next.expForItem += gained;
      next.expForMakeItem += gained;

      const iqFactor = Math.max(1, 7 - Math.floor(next.iq / 15));
      const baseNeed = Math.max(1, manual.expNeeded);

      while (true) {
        const existingSkill = manual.teachesSkillId
          ? next.skills.find((s) => s.skillId === manual.teachesSkillId)
          : undefined;
        if (existingSkill && existingSkill.level >= 10) {
          next.xiulianItemId = undefined;
          break;
        }
        const curLv = existingSkill ? existingSkill.level : 0;
        // Scale exp need conservatively so both sampleMod & JYX2 progress reliably
        const stepNeed = Math.max(
          baseNeed,
          Math.round(baseNeed * (manual.expNeeded >= 50 ? 1 + curLv * 0.5 : iqFactor * (1 + curLv * 0.5)))
        );
        if (next.expForItem < stepNeed) break;

        next.expForItem -= stepNeed;
        next.maxHp = Math.min(999, next.maxHp + manual.maxHp);
        next.maxMp = Math.min(999, next.maxMp + manual.maxMp);
        next.attack = Math.min(100, next.attack + manual.attack);
        next.defence = Math.min(100, next.defence + manual.defence);
        next.qinggong = Math.min(100, next.qinggong + manual.qinggong);
        next.heal = Math.min(100, next.heal + (manual.healGain ?? 0));
        next.usePoison = Math.min(100, next.usePoison + (manual.usePoisonGain ?? 0));
        next.dePoison = Math.min(100, next.dePoison + (manual.dePoisonGain ?? 0));
        next.antiPoison = Math.min(100, next.antiPoison + (manual.antiPoisonGain ?? 0));
        next.quanzhang = Math.min(100, next.quanzhang + (manual.quanzhangGain ?? 0));
        next.yujian = Math.min(100, next.yujian + (manual.yujianGain ?? 0));
        next.shuadao = Math.min(100, next.shuadao + (manual.shuadaoGain ?? 0));
        next.qimen = Math.min(100, next.qimen + (manual.qimenGain ?? 0));
        next.anqi = Math.min(100, next.anqi + (manual.anqiGain ?? 0));
        next.wuxuechangshi = Math.min(100, next.wuxuechangshi + (manual.wuxueGain ?? 0));
        if (manual.grantsZuoyouhubo) next.zuoyouhubo = true;
        next.hp = Math.min(next.maxHp, next.hp + manual.maxHp);
        next.mp = Math.min(next.maxMp, next.mp + manual.maxMp);

        if (manual.teachesSkillId) {
          const skillDef = skillsById.get(manual.teachesSkillId);
          if (existingSkill) {
            if (existingSkill.level < 10) {
              existingSkill.level += 1;
              logs.push(
                `${next.name} 研习《${manual.name}》有成，【${skillDef?.name ?? manual.teachesSkillId}】升至 ${existingSkill.level} 重！`
              );
              if (existingSkill.level >= 10) {
                next.xiulianItemId = undefined;
                break;
              }
            }
          } else {
            next.skills.push({
              skillId: manual.teachesSkillId,
              level: 1,
              exp: 0,
            });
            const sName = skillDef?.name ?? manual.teachesSkillId;
            learnedSkillNames.push(sName);
            logs.push(`${next.name} 习得新武学【${sName}】！`);
          }
        } else {
          logs.push(`${next.name} 修炼《${manual.name}》圆满，功力大增！`);
          next.xiulianItemId = undefined;
          break;
        }
      }

      // LianZhiItem (alchemy / crafting from manual)
      if (manual.makeItems?.length && manual.needMaterialId && manual.expForMakeItem) {
        const makeNeed = iqFactor * manual.expForMakeItem;
        const costEntry = inventory.find((e) => e.itemId === manual.needMaterialId);
        if (
          next.expForMakeItem >= makeNeed &&
          costEntry &&
          costEntry.count >= manual.makeItems.length
        ) {
          const pick =
            manual.makeItems[Math.floor(Math.random() * manual.makeItems.length)];
          const hasOut = inventory.some((e) => e.itemId === pick.itemId && e.count > 0);
          const outCount = hasOut ? 1 : 1 + Math.floor(Math.random() * 3);
          craftedItems.push({
            itemId: pick.itemId,
            count: outCount,
            costItemId: manual.needMaterialId,
            costCount: pick.count,
          });
          next.expForMakeItem = 0;
          const craftedName = itemsById.get(pick.itemId)?.name ?? pick.itemId;
          logs.push(`${next.name} 炼制出【${craftedName}】 × ${outCount}！`);
        }
      }
    }
  }

  return { role: next, levelsGained, learnedSkillNames, craftedItems, logs };
}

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

export function canUseItem(
  role: RoleInstance,
  item: ItemDef
): { ok: boolean; needsCastration?: boolean; reason?: string } {
  if (item.type === 'quest' || item.type === 'hidden_weapon') {
    return { ok: false, reason: '该物品无法直接装备或修炼' };
  }
  if (item.type === 'consumable') return { ok: true };

  if (item.type === 'manual') {
    // Already learned this martial art -> allow continuing to equip for upgrades
    if (
      item.teachesSkillId &&
      role.skills.some((s) => s.skillId === item.teachesSkillId)
    ) {
      return { ok: true };
    }
    if (item.onlySuitableRoleId && item.onlySuitableRoleId !== role.characterId) {
      return { ok: false, reason: '此秘籍仅限特定人物修炼' };
    }
    if (item.needCastration) {
      if (role.sex === 'female') {
        return { ok: false, reason: '女性角色无法修炼此神功' };
      }
      if (role.sex === 'male') {
        return { ok: true, needsCastration: true };
      }
    }
    if (
      item.needMpType &&
      item.needMpType !== 'harmony' &&
      role.mpType !== 'harmony' &&
      role.mpType !== item.needMpType
    ) {
      return {
        ok: false,
        reason: `内力属性不合（需${item.needMpType === 'yin' ? '阴' : '阳'}性内力）`,
      };
    }
    if (item.teachesSkillId && role.skills.length >= 10) {
      return { ok: false, reason: '已学武学已达上限（10种）' };
    }
  }

  if (item.requiredStat) {
    const val = role[item.requiredStat.stat];
    if (val < item.requiredStat.min) {
      return {
        ok: false,
        reason: `需要 ${STAT_LABEL_ZH[item.requiredStat.stat] ?? item.requiredStat.stat} ≥ ${item.requiredStat.min}（当前 ${val}）`,
      };
    }
  }

  if (item.conditions) {
    for (const [statKey, need] of Object.entries(item.conditions)) {
      const curVal = Number((role as Record<string, unknown>)[statKey] ?? 0);
      const label = STAT_LABEL_ZH[statKey] ?? statKey;
      if (need > 0 && curVal < need) {
        return { ok: false, reason: `需要 ${label} ≥ ${need}（当前 ${curVal}）` };
      }
      if (need < 0 && curVal > -need) {
        return { ok: false, reason: `需要 ${label} ≤ ${-need}（当前 ${curVal}）` };
      }
    }
  }

  return { ok: true };
}

export function canCultivateManual(
  role: RoleInstance,
  item: ItemDef
): { ok: boolean; needsCastration?: boolean; reason?: string } {
  if (item.type !== 'manual') {
    return { ok: false, reason: '该物品并非武功秘籍' };
  }
  return canUseItem(role, item);
}

export function useItemOnRole(
  role: RoleInstance,
  item: ItemDef,
  mod: ModPackage
): { ok: boolean; role: RoleInstance; consumed: boolean; message: string } {
  if (item.type === 'weapon' || item.type === 'armor') {
    const isEquip =
      item.type === 'weapon' ? role.weaponId !== item.id : role.armorId !== item.id;
    if (isEquip) {
      const check = canUseItem(role, item);
      if (!check.ok) {
        return {
          ok: false,
          role,
          consumed: false,
          message: check.reason ?? '条件不足',
        };
      }
    }
  }
  if (item.type === 'weapon') {
    return {
      ok: true,
      role: { ...role, weaponId: role.weaponId === item.id ? undefined : item.id },
      consumed: false,
      message:
        role.weaponId === item.id
          ? `${role.name} 卸下了【${item.name}】`
          : `${role.name} 装备了武器【${item.name}】`,
    };
  }
  if (item.type === 'armor') {
    return {
      ok: true,
      role: { ...role, armorId: role.armorId === item.id ? undefined : item.id },
      consumed: false,
      message:
        role.armorId === item.id
          ? `${role.name} 卸下了【${item.name}】`
          : `${role.name} 穿戴了防具【${item.name}】`,
    };
  }
  if (item.type === 'manual') {
    const check = canCultivateManual(role, item);
    if (!check.ok) {
      return {
        ok: false,
        role,
        consumed: false,
        message: check.reason ?? '条件不足',
      };
    }
    return {
      ok: true,
      role: {
        ...role,
        xiulianItemId: role.xiulianItemId === item.id ? undefined : item.id,
        expForItem: 0,
      },
      consumed: false,
      message:
        role.xiulianItemId === item.id
          ? `${role.name} 停止修炼《${item.name}》`
          : `${role.name} 开始研习《${item.name}》`,
    };
  }
  if (item.type !== 'consumable') {
    return {
      ok: false,
      role,
      consumed: false,
      message: `【${item.name}】无法直接使用`,
    };
  }

  const itemsById = buildItemMap(mod);
  const eff = getEffectiveStats(role, itemsById);
  const next: RoleInstance = { ...role };
  next.maxHp = Math.min(999, next.maxHp + item.maxHp);
  next.maxMp = Math.min(999, next.maxMp + item.maxMp);
  next.attack = Math.min(100, next.attack + item.attack);
  next.defence = Math.min(100, next.defence + item.defence);
  next.qinggong = Math.min(100, next.qinggong + item.qinggong);
  next.antiPoison = Math.min(100, next.antiPoison + (item.antiPoisonGain ?? 0));
  next.pinde = Math.min(100, Math.max(0, next.pinde + (item.pindeGain ?? 0)));

  const capHp = eff.maxHp + item.maxHp;
  const capMp = eff.maxMp + item.maxMp;
  next.hurt = Math.max(0, next.hurt - item.hurtRestore);
  next.poison = Math.max(0, next.poison - item.poisonRestore);
  next.hp = Math.min(capHp, next.hp + item.hpRestore);
  next.mp = Math.min(capMp, next.mp + item.mpRestore);
  next.tili = Math.min(100, next.tili + item.tiliRestore);

  return {
    ok: true,
    role: next,
    consumed: item.consumable,
    message: `${role.name} 服用了【${item.name}】`,
  };
}

export function healAllyOutOfBattle(
  healer: RoleInstance,
  target: RoleInstance,
  mod: ModPackage
): { ok: boolean; healer: RoleInstance; target: RoleInstance; message: string } {
  if (healer.heal < 20) {
    return { ok: false, healer, target, message: `${healer.name} 医疗不足 20` };
  }
  if (healer.tili < 50) {
    return { ok: false, healer, target, message: `${healer.name} 体力不足（需≥50）` };
  }
  const itemsById = buildItemMap(mod);
  const eff = getEffectiveStats(target, itemsById);
  const amount = Math.max(15, Math.round(healer.heal * 1.4));
  const nextHp = Math.min(eff.maxHp, target.hp + amount);
  const nextHurt = Math.max(0, target.hurt - Math.floor(healer.heal / 3));
  const healed = nextHp > target.hp || nextHurt < target.hurt;
  const nextHealer = { ...healer, tili: healed ? Math.max(0, healer.tili - 2) : healer.tili };
  const nextTarget = {
    ...target,
    hp: nextHp,
    hurt: nextHurt,
  };
  return {
    ok: true,
    healer: nextHealer,
    target: nextTarget,
    message: `${healer.name} 为 ${target.name} 医疗，恢复 ${nextTarget.hp - target.hp} 点生命`,
  };
}

export function depoisonAllyOutOfBattle(
  healer: RoleInstance,
  target: RoleInstance
): { ok: boolean; healer: RoleInstance; target: RoleInstance; message: string } {
  if (healer.dePoison < 20) {
    return { ok: false, healer, target, message: `${healer.name} 解毒不足 20` };
  }
  if (healer.tili < 10) {
    return { ok: false, healer, target, message: `${healer.name} 体力不足` };
  }
  const detox = Math.max(15, Math.floor(healer.dePoison * 0.8));
  const nextPoison = Math.max(0, target.poison - detox);
  const cured = nextPoison < target.poison;
  const nextHealer = { ...healer, tili: cured ? Math.max(0, healer.tili - 2) : healer.tili };
  const nextTarget = {
    ...target,
    poison: nextPoison,
  };
  return {
    ok: true,
    healer: nextHealer,
    target: nextTarget,
    message: `${healer.name} 为 ${target.name} 运功逼毒，中毒降低 ${target.poison - nextTarget.poison}`,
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

export function restParty(
  party: RoleInstance[],
  mod: ModPackage,
  mode: 'rest' | 'restFight' | 'restTeam' = 'rest'
): RoleInstance[] {
  const itemsById = buildItemMap(mod);
  return party.map((role) => {
    const eff = getEffectiveStats(role, itemsById);
    const blocked =
      mode === 'rest'
        ? role.hurt >= 33 || role.poison > 0
        : mode === 'restFight'
          ? role.hurt >= 50 || role.poison > 0
          : false;
    if (blocked) {
      return {
        ...role,
        tili: Math.min(100, role.tili + 20),
      };
    }
    return {
      ...role,
      hp: eff.maxHp,
      mp: eff.maxMp,
      tili: 100,
    };
  });
}
