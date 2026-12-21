import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_MOD } from './fixtures/testModFixture';
import { applyBattleVictoryRewards, createBattleState } from '../battle/battleEngine';
import { applyExpAndLevelUp, createRoleInstance, expNeededForLevel } from '../rpg/roleLogic';
import { setModRulesSource } from '../rules/modRules';
import type { ModRules } from '../schema/modSchema';

function useRules(rules: ModRules | undefined) {
  setModRulesSource(() => rules);
}

afterEach(() => {
  useRules(undefined);
  vi.restoreAllMocks();
});

const expOf = (logs: string[], name: string) =>
  logs.filter((l) => l.startsWith(name) && l.includes('获得经验')).map((l) => Number(l.split('+')[1]));

describe('battle EXP goes to members who fought', () => {
  const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
  const others = TEST_MOD.characters.filter((c) => c.id !== TEST_MOD.protagonistId).slice(0, 2);
  const battleDef = { ...TEST_MOD.battles[0], rewardExp: 60 };

  function setup() {
    const a = createRoleInstance(protDef);
    const b = createRoleInstance(others[0]);
    const c = createRoleInstance(others[1]);
    // Only A and B take the field; B falls.
    const state = createBattleState(battleDef, [a, b], TEST_MOD);
    state.units = state.units.map((u) => (u.team === 'player' && u.role.characterId === b.characterId ? { ...u, alive: false } : u));
    return { a, b, c, state };
  }

  it('benched members get nothing, fallen ones only their own earnings', () => {
    const { a, b, c, state } = setup();
    const res = applyBattleVictoryRewards(battleDef, [a, b, c], [], TEST_MOD, { [b.characterId]: 30 }, null, state);
    const [na, nb, nc] = res.party;
    expect(nc).toBe(c);
    expect(nb.exp + nb.level * 1000).toBeGreaterThanOrEqual(b.exp + b.level * 1000);
    expect(res.logs.some((l) => l.includes(c.name))).toBe(false);
    expect(res.logs).toContain(`${b.name} 获得经验 +30`);
    expect(res.logs).toContain(`${a.name} 获得经验 +60`);
    expect(na).not.toBe(a);
  });

  it('battleExpSplit divides the reward among survivors', () => {
    useRules({ battleExpSplit: true });
    const { a, b, c, state } = setup();
    state.units = state.units.map((u) => ({ ...u, alive: u.team === 'player' ? true : u.alive }));
    const res = applyBattleVictoryRewards(battleDef, [a, b, c], [], TEST_MOD, undefined, null, state);
    expect(expOf(res.logs, a.name)).toEqual([30]);
    expect(expOf(res.logs, b.name)).toEqual([30]);
  });

  it('without a battle state every member still gets the full reward', () => {
    const { a, b } = setup();
    const res = applyBattleVictoryRewards(battleDef, [a, b], [], TEST_MOD);
    expect(expOf(res.logs, a.name)).toEqual([60]);
    expect(expOf(res.logs, b.name)).toEqual([60]);
  });
});

describe('level-up growth', () => {
  function hero() {
    const role = createRoleInstance(TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!);
    return { ...role, level: 1, exp: 0, tili: 10, hurt: 40, poison: 30, hpInc: 3, iq: 39, heal: 30, quanzhang: 15, attack: 30, defence: 30, qinggong: 30, maxHp: 100, maxMp: 100 };
  }

  it('refills stamina, clears injury and poison, grows trained skills (default formula)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const role = hero();
    const res = applyExpAndLevelUp(role, expNeededForLevel(1, role), TEST_MOD);
    expect(res.levelsGained).toBe(1);
    expect(res.role.tili).toBe(100);
    expect(res.role.hurt).toBe(0);
    expect(res.role.poison).toBe(0);
    expect(res.role.heal).toBe(32);
    expect(res.role.quanzhang).toBe(15);
    expect(res.role.attack).toBe(32);
  });

  it('jyx2 formula matches RoleInstance.LevelUp', () => {
    useRules({ levelUpFormula: 'jyx2' });
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const role = hero();
    const res = applyExpAndLevelUp(role, expNeededForLevel(1, role), TEST_MOD);
    expect(res.role.maxHp).toBe(100 + (3 + 2) * 3);
    // iq 39: a = Random.Range(0, floor(29 / 20) + 2) + 1 = 3
    expect(res.role.maxMp).toBe(100 + (9 - 3) * 4);
    expect(res.role.attack).toBe(33);
    expect(res.role.defence).toBe(33);
    expect(res.role.qinggong).toBe(33);
  });
});

describe('manual cultivation (jyx2 UseItem on completion)', () => {
  function withManual(extra: Record<string, unknown>) {
    const mod = structuredClone(TEST_MOD);
    const base = mod.items.find((i) => i.id === 'cangjian_manual')!;
    const manual = { ...base, id: 'test_manual', name: '《测试秘籍》', teachesSkillId: undefined, requiredStat: undefined, expNeeded: 1, ...extra };
    mod.items.push(manual as typeof base);
    const role = { ...createRoleInstance(mod.characters[0]), xiulianItemId: 'test_manual', mpType: 'yin' as const, iq: 90 };
    return { mod, role };
  }

  it('a manual with setsMpType harmonises the inner force (十八泥偶)', () => {
    const { mod, role } = withManual({ setsMpType: 'harmony' });
    const res = applyExpAndLevelUp(role, 10, mod);
    expect(res.role.mpType).toBe('harmony');
  });

  it('a manual with makeItems crafts its product from the material (霹雳秘籍)', () => {
    const { mod, role } = withManual({
      makeItems: [{ itemId: 'cangjian_manual', count: 10 }],
      needMaterialId: 'material_x',
      expForMakeItem: 1,
    });
    const res = applyExpAndLevelUp(role, 200, mod, [{ itemId: 'material_x', count: 10 }]);
    expect(res.craftedItems.some((c) => c.itemId === 'cangjian_manual' && c.costItemId === 'material_x')).toBe(true);
  });
});
