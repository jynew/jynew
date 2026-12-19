import { describe, expect, it } from 'vitest';
import { SKIP_NEXT_TURN_TAG } from '../extensions/coreHookTypes';
import {
  applyStartOfTurnPoisonHurt,
  computeBestAIAction,
  createBattleState,
  executeAICustomAction,
  executeHealAction,
  executeSkill,
  type BattleState,
} from '../presets/classicWuxia/battleEngine';
import { createRoleInstance, depoisonAllyOutOfBattle } from '../presets/classicWuxia/roleLogic';
import { TsModRuntime } from '../runtime/tsModRuntime';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

function setup(): { mod: ModPackage; state: BattleState } {
  const mod: ModPackage = structuredClone(TEST_MOD);
  const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
  const base = mod.battles.find((b) => b.id === 'battle_village_spar')!;
  const battleDef = { ...base, enemies: [base.enemies[0], { ...base.enemies[0] }] };
  const state = createBattleState(battleDef, [createRoleInstance(protDef)], mod);
  const player = state.units.find((u) => u.team === 'player')!;
  const [target, guard] = state.units.filter((u) => u.team === 'enemy');
  // Line them up: player | target | guard (guard stands behind, out of the LINE skill's reach is fine).
  target.col = player.col + 1;
  target.row = player.row;
  guard.col = player.col;
  guard.row = player.row + 3;
  for (const u of state.units) {
    u.role.maxMp = 200;
    u.role.mp = 100;
    u.role.hurt = 0;
    u.role.poison = 0;
  }
  state.activeUnitIndex = state.turnOrder.indexOf(player.unitId);
  return { mod, state };
}

describe('battle.calcSkillDamage extended results', () => {
  it('applies injury / poison / MP drain, redirected damage and lost turns', async () => {
    const { mod, state } = setup();
    const [target, guard] = state.units.filter((u) => u.team === 'enemy');
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.calcSkillDamage', (ctx) => {
            if (ctx.isEstimate) return { damage: 10 };
            return {
              damage: 10,
              hurt: 7,
              poison: 9,
              targetMpDelta: -30,
              casterMpDelta: 30,
              casterMaxMpDelta: 5,
              redirect: [{ unitId: '${guard.unitId}', damage: 40, popupText: '挡刀-40' }],
              endUnitTurn: ['${guard.unitId}'],
            };
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const guardHp = guard.role.hp;
      const res = executeSkill(
        state,
        player.unitId,
        'qingyun_sword',
        { col: target.col, row: target.row },
        mod,
        () => 0.5,
        false,
        rt
      );
      expect(res.ok).toBe(true);
      const after = (id: string) => res.state.units.find((u) => u.unitId === id)!;
      expect(after(target.unitId).role.hurt).toBe(7);
      expect(after(target.unitId).role.poison).toBe(9);
      expect(after(target.unitId).role.mp).toBe(70);
      expect(after(player.unitId).role.maxMp).toBe(205);
      expect(after(player.unitId).role.mp).toBeGreaterThan(state.units.find((u) => u.unitId === player.unitId)!.role.mp - 1);
      expect(after(guard.unitId).role.hp).toBe(Math.max(0, guardHp - 40));
      expect(after(guard.unitId).tags?.[SKIP_NEXT_TURN_TAG]).toBe(true);
      expect(res.state.lastPopups.some((p) => p.text === '挡刀-40')).toBe(true);

      // The guard's next turn is skipped once, then the mark is gone.
      const guardTurn: BattleState = {
        ...res.state,
        status: 'ongoing',
        activeUnitIndex: res.state.turnOrder.indexOf(guard.unitId),
      };
      const start = applyStartOfTurnPoisonHurt(guardTurn, rt);
      expect(start.skipTurn).toBe(true);
      expect(start.state.units.find((u) => u.unitId === guard.unitId)!.tags?.[SKIP_NEXT_TURN_TAG]).toBeUndefined();
    } finally {
      rt.dispose();
    }
  });
});

describe('battle.calcSupportEffect', () => {
  it('lets a MOD decide heal / detox results in and out of battle', async () => {
    const { mod, state } = setup();
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.calcSupportEffect', (ctx) => {
            if (ctx.mode === 'heal') return { hp: 123, hurt: -5, mp: 11, tili: 9, popupText: 'mod-heal', logs: ['healed:' + ctx.inBattle] };
            if (ctx.mode === 'depoison') return { poison: -ctx.target.poison, tili: 0 };
            return {};
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      player.role.heal = 80;
      player.role.tili = 100;
      player.role.hp = 10;
      player.role.maxHp = 500;
      player.role.hurt = 20;
      const res = executeHealAction(state, player.unitId, { col: player.col, row: player.row }, mod, () => 0.5, rt);
      expect(res.ok).toBe(true);
      const healed = res.state.units.find((u) => u.unitId === player.unitId)!;
      expect([healed.role.hp, healed.role.hurt, healed.role.mp, healed.role.tili]).toEqual([133, 15, 111, 91]);
      expect(res.state.lastPopups[0].text).toBe('mod-heal');
      expect(res.state.logs).toContain('healed:true');

      const doctor = { ...createRoleInstance(mod.characters[0]), dePoison: 60, tili: 50 };
      const patient = { ...createRoleInstance(mod.characters[0]), poison: 77 };
      const cured = depoisonAllyOutOfBattle(doctor, patient, rt, mod);
      expect(cured.target.poison).toBe(0);
      expect(cured.healer.tili).toBe(50);
    } finally {
      rt.dispose();
    }
  });
});

describe('sdk.battle.query', () => {
  it('answers tactical questions on the live battle without changing it', async () => {
    const { mod, state } = setup();
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.onTurnStart', (ctx) => {
            const q = sdk.battle.query;
            const me = ctx.state.units.find((u) => u.team === 'player');
            const foe = ctx.state.units.find((u) => u.team === 'enemy');
            const reach = q.getReachableCells(me.unitId);
            const cast = q.getCastableCells(me.unitId, 'qingyun_sword');
            const aim = cast[0];
            sdk.state.setFlag('q', JSON.stringify({
              grid: q.getGrid(),
              reach: reach.length,
              moves: q.getMovePoints(me.unitId),
              path: q.findPath(me.unitId, reach[reach.length - 1])?.length ?? -1,
              cast: cast.length,
              hit: aim ? q.getAffectedCells(me.unitId, 'qingyun_sword', aim).length : 0,
              dmg: q.estimateDamage(me.unitId, 'qingyun_sword', foe.unitId),
              at: q.getUnitAt({ col: foe.col, row: foe.row })?.unitId === foe.unitId,
              range: q.getActionRange(me.unitId, 'heal'),
            }));
            return {};
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const before = JSON.stringify(state.units);
      applyStartOfTurnPoisonHurt(state, rt);
      const flag = rt.getSdk().state.getFlag('q');
      const q = JSON.parse(String(flag));
      expect(q.grid).toEqual({ cols: state.grid.cols, rows: state.grid.rows });
      expect(q.reach).toBeGreaterThan(0);
      expect(q.moves).toBeGreaterThan(0);
      expect(q.path).toBeGreaterThan(0);
      expect(q.cast).toBeGreaterThan(0);
      expect(q.hit).toBeGreaterThan(0);
      expect(q.dmg).toBeGreaterThan(0);
      expect(q.at).toBe(true);
      expect(q.range).toBeGreaterThan(0);
      expect(JSON.stringify(state.units)).toBe(before);
    } finally {
      rt.dispose();
    }
  });
});

describe('AI item / wait / custom actions', () => {
  it('passes item and custom decisions through and runs the custom action', async () => {
    const { mod, state } = setup();
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.decideAI', (ctx) =>
            ctx.unit.team === 'enemy'
              ? { actionKind: 'custom', customId: 'roar', rest: false }
              : { actionKind: 'item', itemId: 'herb', rest: false });
          sdk.hook('battle.aiCustomAction', (ctx) => {
            for (const u of sdk.battle.getUnits()) if (u.team !== ctx.unit.team) sdk.battle.setBuff(u.unitId, 'fear', 2);
            return { logs: ['roar:' + ctx.customId] };
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const enemy = state.units.find((u) => u.team === 'enemy')!;
      const mine = computeBestAIAction(state, player.unitId, mod, rt);
      expect([mine.actionKind, mine.itemId]).toEqual(['item', 'herb']);
      const theirs = computeBestAIAction(state, enemy.unitId, mod, rt);
      expect([theirs.actionKind, theirs.customId]).toEqual(['custom', 'roar']);

      const enemyTurn = { ...state, activeUnitIndex: state.turnOrder.indexOf(enemy.unitId) };
      const res = executeAICustomAction(enemyTurn, enemy.unitId, 'roar', undefined, rt);
      expect(res.ok).toBe(true);
      expect(res.state.units.find((u) => u.unitId === player.unitId)!.buffs?.fear).toBe(2);
      expect(res.state.units.find((u) => u.unitId === enemy.unitId)!.hasActed).toBe(true);
      expect(res.state.logs).toContain('roar:roar');
      expect(state.units.find((u) => u.unitId === player.unitId)!.buffs?.fear).toBeUndefined();
    } finally {
      rt.dispose();
    }
  });
});

describe('sdk.battle.setAmbientVfx', () => {
  it('stores looping battle-wide VFX on the battle created in battle.onInit', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.onInit', (ctx) => {
            sdk.battle.setAmbientVfx(['xxm_weather_snow', '', 'xxm_weather_rain']);
            return ctx.state;
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
      const battleDef = mod.battles.find((b) => b.id === 'battle_village_spar')!;
      const state = createBattleState(battleDef, [createRoleInstance(protDef)], mod, null, rt);
      expect(state.ambientVfx).toEqual(['xxm_weather_snow', 'xxm_weather_rain']);
    } finally {
      rt.dispose();
    }
  });
});

describe('battle.onCastMp stamina and effective level', () => {
  it('lets a MOD set the stamina cost and the level a cast uses', async () => {
    const { mod, state } = setup();
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.onCastMp', (ctx) => {
            sdk.state.setFlag('cast', ctx.effectiveLevel + '/' + ctx.tiliCost);
            return { tiliCost: 0, effectiveLevel: 99 };
          });
          sdk.hook('battle.calcSkillDamage', (ctx) => {
            if (!ctx.isEstimate) sdk.state.setFlag('lvl', String(ctx.skillLevel));
            return { damage: 1 };
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const target = state.units.find((u) => u.team === 'enemy')!;
      player.role.tili = 50;
      const res = executeSkill(state, player.unitId, 'qingyun_sword', { col: target.col, row: target.row }, mod, () => 0.5, false, rt);
      expect(res.ok).toBe(true);
      expect(res.state.units.find((u) => u.unitId === player.unitId)!.role.tili).toBe(50);
      expect(rt.getSdk().state.getFlag('cast')).toMatch(/^\d+\/\d+$/);
      // Clamped to the engine's skill level cap.
      expect(Number(rt.getSdk().state.getFlag('lvl'))).toBe(10);
    } finally {
      rt.dispose();
    }
  });
});

describe('carried items, updateUnit and support / item estimates', () => {
  it('gives enemies their own supply and lets scripts preview and change units', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    const base = mod.battles.find((b) => b.id === 'battle_village_spar')!;
    const battleDef = { ...base, enemies: [{ ...base.enemies[0], items: [{ itemId: 'jiuhua_pill', count: 2 }] }] };
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.onTurnStart', (ctx) => {
            const q = sdk.battle.query;
            const me = ctx.state.units.find((u) => u.team === 'enemy');
            const foe = ctx.state.units.find((u) => u.team === 'player');
            const pill = q.estimateItem(me.unitId, 'jiuhua_pill', me.unitId);
            const dart = q.estimateItem(me.unitId, 'thunder_dart', foe.unitId);
            const farAway = q.estimateItem(me.unitId, 'thunder_dart', foe.unitId, { col: foe.col + 40, row: foe.row });
            sdk.state.setFlag('est', JSON.stringify({ pill, dart, farAway, hpNow: sdk.battle.getUnit(me.unitId).role.hp }));
            sdk.battle.updateUnit(me.unitId, { role: { attack: 777, hp: 999999 }, tags: { boss: true }, items: [] });
            return {};
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const state = createBattleState(battleDef, [createRoleInstance(protDef)], mod, null, rt);
      const enemy = state.units.find((u) => u.team === 'enemy')!;
      expect(enemy.items).toEqual([{ itemId: 'jiuhua_pill', count: 2 }]);
      enemy.role.hp = 1;
      const player = state.units.find((u) => u.team === 'player')!;
      enemy.col = player.col + 1;
      enemy.row = player.row;
      const turn: BattleState = { ...state, activeUnitIndex: state.turnOrder.indexOf(enemy.unitId) };
      const out = applyStartOfTurnPoisonHurt(turn, rt).state;

      const est = JSON.parse(String(rt.getSdk().state.getFlag('est')));
      expect(est.pill.hp).toBeGreaterThan(0);
      expect(est.dart.hp).toBeLessThan(0);
      expect(est.farAway).toBeNull(); // out of range when thrown from there
      expect(est.hpNow).toBe(1); // previews leave the fight untouched

      const after = out.units.find((u) => u.unitId === enemy.unitId)!;
      expect(after.role.attack).toBe(777);
      expect(after.role.hp).toBe(after.role.maxHp);
      expect(after.tags?.boss).toBe(true);
      expect(after.items).toEqual([]);
    } finally {
      rt.dispose();
    }
  });
});
