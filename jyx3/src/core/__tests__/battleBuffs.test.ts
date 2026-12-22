import { afterEach, describe, expect, it } from 'vitest';
import {
  applyBuffToBearer,
  listBuffBadges,
  setBuffDefSource,
  sumBuffStats,
  type BuffBearer,
} from '../battle/battleBuffs';
import {
  advanceTurn,
  applyStartOfTurnPoisonHurt,
  createBattleState,
  estimateSkillDamage,
  getActiveUnit,
  getMovePoints,
  type BattleState,
} from '../presets/classicWuxia/battleEngine';
import { createRoleInstance } from '../presets/classicWuxia/roleLogic';
import { TsModRuntime } from '../runtime/tsModRuntime';
import type { BuffDef, ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const BUFFS: BuffDef[] = [
  { id: 'bleed', name: '流血', kind: 'debuff', duration: 2, maxStacks: 5, perStack: { hpPerTurn: -10 } },
  { id: 'might', name: '神力', kind: 'buff', stacking: 'max', perStack: { attack: 30, damageDealtPct: 50 } },
  { id: 'guard', name: '护体', kind: 'buff', perStack: { damageTakenPct: -50 } },
  { id: 'swift', name: '疾行', kind: 'buff', tickOn: 'turnStart', duration: 1, perStack: { movePoints: 2 } },
  { id: 'focus', name: '凝神', duration: 1, expire: 'oneStack' },
  { id: 'secret', name: '暗记', hidden: true },
];

function setup(): { mod: ModPackage; state: BattleState } {
  const mod: ModPackage = { ...structuredClone(TEST_MOD), buffs: structuredClone(BUFFS) };
  setBuffDefSource(() => mod.buffs);
  const hero = mod.characters.find((c) => c.id === mod.protagonistId)!;
  const state = createBattleState(mod.battles[0], [createRoleInstance(hero)], mod);
  for (const u of state.units) {
    u.role.maxHp = 500;
    u.role.hp = 500;
    u.role.tili = 100;
  }
  return { mod, state };
}

afterEach(() => setBuffDefSource(() => undefined));

describe('buff definitions', () => {
  it('stack by their rules and reset the duration', () => {
    setup();
    const u: BuffBearer = {};
    expect(applyBuffToBearer(u, 'bleed', { stacks: 3 })).toBe(3);
    expect(applyBuffToBearer(u, 'bleed', { stacks: 4 })).toBe(5);
    expect(u.buffTurns?.bleed).toBe(2);
    expect(applyBuffToBearer(u, 'might', { stacks: 2 })).toBe(2);
    expect(applyBuffToBearer(u, 'might', { stacks: 1 })).toBe(2);
    expect(u.buffTurns?.might).toBeUndefined();
    expect(applyBuffToBearer(u, 'unknown', { stacks: 2 })).toBe(2);
    expect(sumBuffStats(u)).toMatchObject({ attack: 60, damageDealtPct: 100 });

    u.buffs = { ...u.buffs, secret: 1 };
    const badges = listBuffBadges(u);
    expect(badges.map((b) => b.id)).toEqual(['bleed', 'might', 'unknown']);
    expect(badges.find((b) => b.id === 'bleed')).toMatchObject({ stacks: 5, turns: 2, kind: 'debuff' });
    expect(badges.find((b) => b.id === 'unknown')?.undeclared).toBe(true);
  });

  it('fills the stacks into a buff text and leaves buffs without one as icons', () => {
    setBuffDefSource(() => [
      { id: 'ry.buff.26', name: '翩鸿', text: '<color=#DD2222>翩鸿$n</color>' },
      { id: 'silent', name: '占位', text: '' },
      { id: 'plain', name: '御' },
    ]);
    const badges = listBuffBadges({ buffs: { 'ry.buff.26': 3, silent: 1, plain: 2 } });
    expect(badges.map((b) => b.text)).toEqual(['<color=#DD2222>翩鸿3</color>', '', undefined]);
  });
});

describe('buffs in battle', () => {
  it('tick on the bearer turn end, count down and expire', () => {
    const { mod, state } = setup();
    const active = getActiveUnit(state)!;
    applyBuffToBearer(active, 'bleed', { stacks: 2 });
    applyBuffToBearer(active, 'focus', { stacks: 2 });

    const after1 = advanceTurn(state, mod);
    const u1 = after1.units.find((u) => u.unitId === active.unitId)!;
    expect(u1.role.hp).toBe(480);
    expect(u1.buffTurns?.bleed).toBe(1);
    // `oneStack`: the duration ran out, one stack went and the countdown restarted.
    expect(u1.buffs?.focus).toBe(1);
    expect(u1.buffTurns?.focus).toBe(1);

    // Back to that unit and end its turn again: the last bleed tick removes it.
    const again: BattleState = {
      ...after1,
      activeUnitIndex: after1.turnOrder.indexOf(active.unitId),
      units: after1.units.map((u) => ({ ...u, hasActed: false, isWaiting: false })),
    };
    const after2 = advanceTurn(again, mod);
    const u2 = after2.units.find((u) => u.unitId === active.unitId)!;
    expect(u2.role.hp).toBe(460);
    expect(u2.buffs?.bleed).toBeUndefined();
    expect(u2.buffTurns?.bleed).toBeUndefined();
    expect(u2.buffs?.focus).toBeUndefined();
    expect(after2.logs.join('\n')).toContain('流血');
  });

  it('never kills with damage over time', () => {
    const { mod, state } = setup();
    const active = getActiveUnit(state)!;
    active.role.hp = 15;
    applyBuffToBearer(active, 'bleed', { stacks: 5 });
    const after = advanceTurn(state, mod);
    expect(after.units.find((u) => u.unitId === active.unitId)!.role.hp).toBe(1);
  });

  it('tick at turn start and add move points', () => {
    const { mod, state } = setup();
    const active = getActiveUnit(state)!;
    const base = getMovePoints(active, mod);
    applyBuffToBearer(active, 'swift');
    expect(getMovePoints(active, mod)).toBe(base + 2);
    const res = applyStartOfTurnPoisonHurt(state);
    expect(res.state.units.find((u) => u.unitId === active.unitId)!.buffs?.swift).toBeUndefined();
  });

  it('raise attack, damage dealt and lower damage taken', () => {
    const { mod, state } = setup();
    const caster = state.units.find((u) => u.team === 'player')!;
    const target = state.units.find((u) => u.team === 'enemy')!;
    const skill = mod.skills.find((s) => caster.role.skills.some((k) => k.skillId === s.id) && s.damageType !== 1)!;
    const plain = estimateSkillDamage(caster, target, skill, 1, mod, { units: state.units });
    applyBuffToBearer(caster, 'might');
    const strong = estimateSkillDamage(caster, target, skill, 1, mod, { units: state.units });
    expect(strong).toBeGreaterThan(plain);
    applyBuffToBearer(target, 'guard');
    const guarded = estimateSkillDamage(caster, target, skill, 1, mod, { units: state.units });
    expect(guarded).toBeLessThan(strong);
  });
});

describe('buff hooks and sdk', () => {
  it('lets scripts apply buffs and change ticks and totals', async () => {
    const { mod, state } = setup();
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.onTurnStart', (ctx, next) => {
            sdk.battle.applyBuff(ctx.unit.unitId, 'bleed', { stacks: 3, turns: 4 });
            return next(ctx);
          });
          sdk.hook('battle.onBuffTick', (ctx) => ({ ...ctx.result, hp: ctx.buffId === 'bleed' ? -1 : ctx.result.hp }));
          sdk.hook('battle.getBuffStats', (ctx) => ({ ...ctx.stats, movePoints: ctx.stats.movePoints + 1 }));
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const active = getActiveUnit(state)!;
      const started = applyStartOfTurnPoisonHurt(state, rt).state;
      const u = started.units.find((x) => x.unitId === active.unitId)!;
      expect(u.buffs?.bleed).toBe(3);
      expect(u.buffTurns?.bleed).toBe(4);
      const base = getMovePoints(u, mod);
      expect(getMovePoints(u, mod, rt)).toBe(base + 1);

      const ended = advanceTurn(started, mod, rt);
      const e = ended.units.find((x) => x.unitId === active.unitId)!;
      expect(e.role.hp).toBe(499);
      expect(e.buffTurns?.bleed).toBe(3);
    } finally {
      rt.dispose();
    }
  });
});
