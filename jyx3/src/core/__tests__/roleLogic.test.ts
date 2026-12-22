import { describe, expect, it } from 'vitest';
import { TEST_MOD } from './fixtures/testModFixture';
import {
  applyExpAndLevelUp,
  buildItemMap,
  createRoleInstance,
  depoisonAllyOutOfBattle,
  evaluateOutOfBattleSupport,
  getEffectiveStats,
  healAllyOutOfBattle,
  rollJyx2ProtagonistStats,
  rollProtagonistStats,
  useItemOnRole,
} from '../rpg/roleLogic';
import { GameSaveDataSchema } from '../schema/saveSchema';

describe('roleLogic & SaveSchema', () => {
  it('rolls protagonist stats deterministically and grants Zuoyouhubo at low IQ', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const role = rollProtagonistStats(protDef, '令狐冲', () => 0.05);
    expect(role.name).toBe('令狐冲');
    expect(role.iq).toBeLessThanOrEqual(45);
    expect(role.zuoyouhubo).toBe(true);
  });

  it('rolls jyx2 protagonist hpInc, maxHp, qimen and babrth cheating 1:1 with V1 (Rows 135/136)', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const low = rollJyx2ProtagonistStats(protDef, '小虾米', () => 0);
    expect(low.hpInc).toBe(3);
    expect(low.maxHp).toBe(38);
    expect(low.hp).toBe(38);
    expect(low.maxMp).toBe(30);
    expect(low.qimen).toBe(20);
    expect(low.mpType).toBe('yin');
    expect(low.iq).toBe(30);
    expect(low.zuoyouhubo).toBe(true);

    const high = rollJyx2ProtagonistStats(protDef, '小虾米', () => 0.99);
    expect(high.hpInc).toBe(7);
    expect(high.maxHp).toBe(50);
    expect(high.maxMp).toBe(40);
    expect(high.qimen).toBe(30);
    expect(high.mpType).toBe('yang');
    expect(high.iq).toBe(95);
    expect(high.zuoyouhubo).toBe(false);

    const cheat = rollJyx2ProtagonistStats(protDef, '小虾米', () => 0, true);
    expect(cheat.hpInc).toBe(7);
    expect(cheat.maxHp).toBe(50);
    expect(cheat.maxMp).toBe(40);
    expect(cheat.attack).toBe(30);
    expect(cheat.qimen).toBe(30);
    expect(cheat.mpType).toBe('harmony');
    expect(cheat.iq).toBeGreaterThanOrEqual(75);
    expect(cheat.zuoyouhubo).toBe(false);
  });

  it('equips weapon/armor and reflects effective stats', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const role = createRoleInstance(protDef);
    const itemsById = buildItemMap(TEST_MOD);
    const eff = getEffectiveStats(role, itemsById);
    expect(eff.attack).toBeGreaterThan(role.attack);
    expect(eff.defence).toBeGreaterThan(role.defence);
  });

  it('cultivates manual via exp gain and unlocks new martial arts skill', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    let role = createRoleInstance(protDef);
    const manual = TEST_MOD.items.find((i) => i.id === 'cangjian_manual')!;
    role.yujian = 40;
    const equipRes = useItemOnRole(role, manual, TEST_MOD);
    expect(equipRes.ok).toBe(true);
    role = equipRes.role;
    expect(role.xiulianItemId).toBe('cangjian_manual');

    const lvRes = applyExpAndLevelUp(role, 260, TEST_MOD);
    expect(lvRes.levelsGained).toBeGreaterThanOrEqual(1);
    expect(lvRes.role.skills.some((s) => s.skillId === 'cangjian_cross')).toBe(true);
    expect(lvRes.role.xiulianItemId).toBe('cangjian_manual');
  });

  it('keeps a stat-only manual equipped after cultivation completes', () => {
    const mod = structuredClone(TEST_MOD);
    const baseManual = mod.items.find((i) => i.id === 'cangjian_manual')!;
    const manual = {
      ...baseManual,
      id: 'stat_only_manual',
      name: '《无名内功谱》',
      teachesSkillId: undefined,
      requiredStat: undefined,
      expNeeded: 1,
    };
    mod.items.push(manual);

    let role = createRoleInstance(mod.characters[0]);
    const equipRes = useItemOnRole(role, manual, mod);
    expect(equipRes.ok).toBe(true);
    role = equipRes.role;

    const result = applyExpAndLevelUp(role, 10, mod);
    expect(result.role.xiulianItemId).toBe(manual.id);
    expect(result.role.attack).toBeGreaterThan(role.attack);
  });

  it('validates GameSaveData round-trip against GameSaveDataSchema', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const role = createRoleInstance(protDef);
    const save = {
      version: '1.0.0' as const,
      slotId: 'slot_1',
      label: 'Test Save',
      modId: TEST_MOD.meta.id,
      modName: TEST_MOD.meta.name,
      savedAt: new Date().toISOString(),
      playtimeSec: 42,
      sceneId: TEST_MOD.startSceneId,
      sceneName: '青云村',
      playerPos: { x: 0, y: 0, z: 8, rotY: 0 },
      silver: 300,
      party: [role],
      inventory: [{ itemId: 'jinchuang_pill', count: 3 }],
      flags: { intro_done: true },
      openedChests: [],
      triggeredOnce: [],
      hiddenEntities: [],
      questLog: [],
    };
    const parsed = GameSaveDataSchema.safeParse(save);
    expect(parsed.success).toBe(true);
  });

  it('matches jyx2 out-of-battle heal and depoison Tili gates and 2-Tili cost', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const healer = createRoleInstance(protDef);
    healer.heal = 35;
    healer.dePoison = 35;
    healer.tili = 49;

    const target = createRoleInstance(protDef);
    target.hp = Math.max(1, target.maxHp - 30);
    target.poison = 40;

    // Heal requires tili >= 50
    expect(healAllyOutOfBattle(healer, target, TEST_MOD).ok).toBe(false);
    healer.tili = 60;
    const hRes = healAllyOutOfBattle(healer, target, TEST_MOD);
    expect(hRes.ok).toBe(true);
    expect(hRes.target.hp).toBeGreaterThan(target.hp);
    expect(hRes.healer.tili).toBe(58);

    // Depoison requires tili >= 10 and costs 2 Tili when poison decreases
    healer.tili = 9;
    expect(depoisonAllyOutOfBattle(healer, target).ok).toBe(false);
    healer.tili = 20;
    const dRes = depoisonAllyOutOfBattle(healer, target);
    expect(dRes.ok).toBe(true);
    expect(dRes.target.poison).toBeLessThan(target.poison);
    expect(dRes.healer.tili).toBe(18);
  });

  it('skips full-HP / unpoisoned / untreatable allies and ranks urgency (Row 126)', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const healer = { ...createRoleInstance(protDef), heal: 50, dePoison: 50, tili: 100 };
    const base = createRoleInstance(protDef);
    const effMaxHp = getEffectiveStats(base, buildItemMap(TEST_MOD)).maxHp;
    const fullHp = { ...base, hp: effMaxHp, hurt: 0, poison: 0 };
    const mild = { ...base, hp: Math.max(1, effMaxHp - 10), hurt: 0, poison: 15 };
    const severe = { ...base, hp: 1, hurt: 30, poison: 80 };

    expect(evaluateOutOfBattleSupport('heal', healer, fullHp, TEST_MOD).usable).toBe(false);
    expect(healAllyOutOfBattle(healer, fullHp, TEST_MOD).ok).toBe(false);
    expect(evaluateOutOfBattleSupport('depoison', healer, fullHp, TEST_MOD).usable).toBe(false);
    expect(depoisonAllyOutOfBattle(healer, fullHp, null, TEST_MOD).ok).toBe(false);

    expect(evaluateOutOfBattleSupport('heal', healer, severe, TEST_MOD).urgency).toBeGreaterThan(
      evaluateOutOfBattleSupport('heal', healer, mild, TEST_MOD).urgency
    );
    expect(evaluateOutOfBattleSupport('depoison', healer, severe, TEST_MOD).urgency).toBeGreaterThan(
      evaluateOutOfBattleSupport('depoison', healer, mild, TEST_MOD).urgency
    );
  });

  it('emits rpg.onUnequipItem when replacing weapon, armor, or manual (Row 128)', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const baseRole = createRoleInstance(protDef);
    const w1 = { ...TEST_MOD.items[0], id: 'tw1', name: '剑一', type: 'weapon' as const, levelReq: 0, onlySuitableRoleId: undefined };
    const w2 = { ...TEST_MOD.items[0], id: 'tw2', name: '剑二', type: 'weapon' as const, levelReq: 0, onlySuitableRoleId: undefined };
    const mod = { ...TEST_MOD, items: [...TEST_MOD.items, w1, w2] };
    const unequipped: Array<{ id: string; slot?: string }> = [];
    const hooks = {
      hasHook: (k: string) => k === 'rpg.onUnequipItem',
      emitHookSync: (k: string, ctx: { item: { id: string }; slot?: string }) => {
        if (k === 'rpg.onUnequipItem') unequipped.push({ id: ctx.item.id, slot: ctx.slot });
      },
      invokeHookSync: <T,>(_k: string, _ctx: unknown, fb: () => T) => fb(),
    };
    const r1 = useItemOnRole(baseRole, w1, mod, hooks as never);
    expect(r1.ok).toBe(true);
    expect(r1.role.weaponId).toBe('tw1');
    const r2 = useItemOnRole(r1.role, w2, mod, hooks as never);
    expect(r2.ok).toBe(true);
    expect(r2.role.weaponId).toBe('tw2');
    expect(unequipped.some((u) => u.id === 'tw1' && u.slot === 'weapon')).toBe(true);
  });
});
