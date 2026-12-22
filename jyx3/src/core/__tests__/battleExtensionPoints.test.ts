import { describe, expect, it } from 'vitest';
import { ENGINE_FORCE_AI_TAG, type ModExtensionHostAdapter } from '../extensions/coreHookTypes';
import { isKnownCoreHook } from '../extensions/coreHookRegistry';
import {
  battleSpeedFactor,
  clampBattleSpeed,
  computeBestAIAction,
  createBattleState,
  deferTurnWait,
  estimateSkillDamage,
  executeItemInBattle,
  executeRest,
  executeSkill,
  getBlockedBattleActions,
  isUnitAIControlled,
  nextBattleSpeed,
  setBattleUnitTeam,
  spawnBattleUnitInState,
  type BattleState,
} from '../presets/classicWuxia/battleEngine';
import { createRoleInstance } from '../presets/classicWuxia/roleLogic';
import { TsModRuntime } from '../runtime/tsModRuntime';
import type { ModPackage, SkillDef } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const DRAIN_SKILL: SkillDef = {
  ...(TEST_MOD.skills.find((s) => s.id === 'basic_fist') as SkillDef),
  id: 'drain_test',
  name: '吸内测试',
  coverType: 'POINT',
  damageType: 1,
  mpCost: 0,
  levels: [{ power: 0, castRange: 1, coverSize: 1, addMp: 0, killMp: 40 }],
};

function setup(): { mod: ModPackage; state: BattleState } {
  const mod: ModPackage = structuredClone(TEST_MOD);
  mod.skills.push(structuredClone(DRAIN_SKILL));
  const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
  const base = mod.battles.find((b) => b.id === 'battle_village_spar')!;
  const battleDef = { ...base, enemies: [base.enemies[0], { ...base.enemies[0] }] };
  const state = createBattleState(battleDef, [createRoleInstance(protDef)], mod);
  const player = state.units.find((u) => u.team === 'player')!;
  const [target, other] = state.units.filter((u) => u.team === 'enemy');
  target.col = player.col + 1;
  target.row = player.row;
  other.col = player.col;
  other.row = player.row + 4;
  for (const u of state.units) {
    u.role.maxMp = 200;
    u.role.mp = 100;
    u.role.tili = 100;
    u.role.hurt = 0;
    u.role.poison = 0;
  }
  player.role.skills.push({ skillId: 'drain_test', level: 1, exp: 0 });
  state.activeUnitIndex = state.turnOrder.indexOf(player.unitId);
  return { mod, state };
}

function script(body: string): Record<string, string> {
  return {
    index: `
      import { defineMod } from 'jyx3';
      export default defineMod((sdk) => {
        ${body}
      });
    `,
  };
}

describe('hook registry', () => {
  it('knows the new battle hooks', () => {
    for (const name of [
      'battle.calcSkillSupport',
      'battle.calcItemDamage',
      'battle.getPartySelectConfig',
      'battle.onPartySelected',
    ]) {
      expect(isKnownCoreHook(name), name).toBe(true);
    }
  });
});

describe('battle.calcSkillDamage branches and context (G12 / G21)', () => {
  it('passes positions, distance, raw level and skill exp on a normal hit', async () => {
    const { mod, state } = setup();
    mod.scripts = script(`
      sdk.hook('battle.calcSkillDamage', (ctx) => {
        if (ctx.isEstimate) return { damage: 1 };
        return {
          damage: 7,
          logs: ['ctx:' + JSON.stringify({ branch: ctx.branch, casterPos: ctx.casterPos, targetPos: ctx.targetPos, aimPos: ctx.aimPos, distance: ctx.distance, rawSkillLevel: ctx.rawSkillLevel, skillExp: ctx.skillExp })],
        };
      });
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const target = state.units.filter((u) => u.team === 'enemy')[0];
      const learned = player.role.skills.find((s) => s.skillId === 'qingyun_sword')!;
      learned.exp = 42;
      const res = executeSkill(state, player.unitId, 'qingyun_sword', { col: target.col, row: target.row }, mod, () => 0.5, false, rt);
      expect(res.ok).toBe(true);
      const line = res.state.logs.find((l) => l.startsWith('ctx:'))!;
      const ctx = JSON.parse(line.slice(4));
      expect(ctx).toEqual({
        branch: 'damage',
        casterPos: { col: player.col, row: player.row },
        targetPos: { col: target.col, row: target.row },
        aimPos: { col: target.col, row: target.row },
        distance: 1,
        rawSkillLevel: learned.level,
        skillExp: 42,
      });
      expect(res.state.units.find((u) => u.unitId === target.unitId)!.role.hp).toBe(target.role.hp - 7);
    } finally {
      rt.dispose();
    }
  });

  it('runs on the MP-drain branch with the default deltas from next()', async () => {
    const { mod, state } = setup();
    mod.scripts = script(`
      sdk.hook('battle.calcSkillDamage', (ctx, next) => {
        if (ctx.branch !== 'drainMp') return next(ctx);
        const def = next(ctx);
        return { ...def, targetMpDelta: def.targetMpDelta * 2, casterMpDelta: 5, damage: 3, logs: ['drain base ' + ctx.baseDamage] };
      });
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const target = state.units.filter((u) => u.team === 'enemy')[0];
      const res = executeSkill(state, player.unitId, 'drain_test', { col: target.col, row: target.row }, mod, () => 0.5, false, rt);
      expect(res.ok).toBe(true);
      const t = res.state.units.find((u) => u.unitId === target.unitId)!;
      const p = res.state.units.find((u) => u.unitId === player.unitId)!;
      // Default drain at rng 0.5 is 40 (+1 -1): doubled to 80.
      expect(t.role.mp).toBe(100 - 80);
      expect(t.role.hp).toBe(target.role.hp - 3);
      expect(p.role.mp).toBe(100 + 5);
      expect(res.state.logs).toContain('drain base 40');
    } finally {
      rt.dispose();
    }
  });

  it('estimates work on copies: hooks cannot change the live battle', async () => {
    const { mod, state } = setup();
    mod.scripts = script(`
      sdk.hook('battle.calcSkillDamage', (ctx) => {
        ctx.caster.role.hp = 1;
        ctx.target.role.mp = 0;
        sdk.battle.setBuff(ctx.target.unitId, 'mark', 3);
        sdk.battle.addLog('estimated');
        return { damage: ctx.isEstimate ? ctx.distance * 100 + ctx.rawSkillLevel : 0 };
      });
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const target = state.units.filter((u) => u.team === 'enemy')[0];
      const before = structuredClone(state);
      const learned = player.role.skills.find((s) => s.skillId === 'qingyun_sword')!;
      const skill = mod.skills.find((s) => s.id === 'qingyun_sword')!;
      const value = estimateSkillDamage(player, target, skill, learned.level, mod, { units: state.units, state }, rt);
      expect(value).toBe(100 + learned.level);
      expect(state).toEqual(before);
    } finally {
      rt.dispose();
    }
  });
});

describe('battle.calcSkillSupport (G12)', () => {
  it('lets a MOD set the effect of a friendly martial art', async () => {
    const { mod, state } = setup();
    mod.scripts = script(`
      sdk.hook('battle.calcSkillSupport', (ctx) => ({
        hp: ctx.base.hp > 0 ? 50 : 0,
        mp: 20,
        hurt: -4,
        poison: -ctx.target.role.poison,
        popupText: 'buff!',
        logs: ['support ' + ctx.skill.id + ' lv' + ctx.rawSkillLevel],
      }));
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      player.role.skills.push({ skillId: 'spring_heal', level: 2, exp: 0 });
      const ally = spawnBattleUnitInState(mod, state, {
        characterId: 'lin_qingyu',
        team: 'player',
        col: player.col,
        row: player.row + 1,
      })!;
      ally.role.hp = 10;
      ally.role.mp = 10;
      ally.role.hurt = 10;
      ally.role.poison = 30;
      const res = executeSkill(state, player.unitId, 'spring_heal', { col: ally.col, row: ally.row }, mod, () => 0.5, false, rt);
      expect(res.ok).toBe(true);
      const a = res.state.units.find((u) => u.unitId === ally.unitId)!;
      expect([a.role.hp, a.role.mp, a.role.hurt, a.role.poison]).toEqual([60, 30, 6, 0]);
      expect(res.state.lastPopups.some((p) => p.text === 'buff!')).toBe(true);
      expect(res.state.logs).toContain('support spring_heal lv2');
    } finally {
      rt.dispose();
    }
  });
});

describe('battle.calcItemDamage (G12)', () => {
  it('lets a MOD set hidden weapon damage, poison and popups', async () => {
    const { mod, state } = setup();
    mod.scripts = script(`
      sdk.hook('battle.calcItemDamage', (ctx) => ({
        damage: ctx.baseDamage + 100,
        poison: 9,
        hurt: 2,
        popupText: 'dart ' + ctx.item.id,
        logs: ['dist ' + ctx.distance],
      }));
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const target = state.units.filter((u) => u.team === 'enemy')[0];
      player.role.anqi = 30;
      const plain = executeItemInBattle(state, player.unitId, 'thunder_dart', { col: target.col, row: target.row }, [{ itemId: 'thunder_dart', count: 2 }], mod, () => 0.5, null);
      const baseDmg = target.role.hp - plain.result.state.units.find((u) => u.unitId === target.unitId)!.role.hp;
      const { result, inventory } = executeItemInBattle(state, player.unitId, 'thunder_dart', { col: target.col, row: target.row }, [{ itemId: 'thunder_dart', count: 2 }], mod, () => 0.5, rt);
      expect(result.ok).toBe(true);
      const t = result.state.units.find((u) => u.unitId === target.unitId)!;
      expect(target.role.hp - t.role.hp).toBe(Math.min(target.role.hp, baseDmg + 100));
      expect([t.role.poison, t.role.hurt]).toEqual([9, 2]);
      expect(result.state.lastPopups.some((p) => p.text === 'dart thunder_dart')).toBe(true);
      expect(result.state.logs).toContain('dist 1');
      expect(inventory.find((e) => e.itemId === 'thunder_dart')?.count ?? 0).toBeLessThanOrEqual(2);
    } finally {
      rt.dispose();
    }
  });
});

describe('spawning, AI control and teams (G9 / G10)', () => {
  it('clones a unit with per-field scaling, overrides, tags and placement', () => {
    const { mod, state } = setup();
    const player = state.units.find((u) => u.team === 'player')!;
    player.role.attack = 80;
    player.role.qinggong = 40;
    player.role.maxHp = 300;
    player.role.hp = 150;
    const clone = spawnBattleUnitInState(mod, state, {
      cloneOfUnitId: player.unitId,
      attrScale: { attack: 0.5, maxHp: 0.5 },
      role: { qinggong: 99, name: '分身' },
      nearUnitId: player.unitId,
      tags: { shadow: true },
      buffs: { guard: 2 },
      unitIdPrefix: 'shadow',
    })!;
    expect(clone.unitId).toMatch(/^shadow_\d+$/);
    expect(clone.team).toBe('player');
    expect(clone.role.characterId).toBe(player.role.characterId);
    expect([clone.role.attack, clone.role.maxHp, clone.role.hp, clone.role.qinggong]).toEqual([40, 150, 75, 99]);
    expect(clone.role.name).toBe('分身');
    expect(clone.role.skills.map((s) => s.skillId)).toEqual(player.role.skills.map((s) => s.skillId));
    expect(clone.role.skills).not.toBe(player.role.skills);
    expect(Math.abs(clone.col - player.col) + Math.abs(clone.row - player.row)).toBe(1);
    expect(clone.tags).toEqual({ shadow: true });
    expect(clone.buffs).toEqual({ guard: 2 });
    expect(state.turnOrder).toContain(clone.unitId);

    const scaled = spawnBattleUnitInState(mod, state, { characterId: 'bandit_grunt', team: 'enemy', attrScale: 2 })!;
    const ref = createRoleInstance(mod.characters.find((c) => c.id === 'bandit_grunt')!);
    expect([scaled.role.maxHp, scaled.role.attack, scaled.role.qinggong]).toEqual([ref.maxHp * 2, ref.attack * 2, ref.qinggong]);
  });

  it('lets sdk.battle spawn, change sides and force AI control in a battle hook', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    mod.scripts = script(`
      sdk.hook('battle.onInit', (ctx, next) => {
        const st = next(ctx);
        const hero = st.units.find((u) => u.team === 'player');
        const foe = st.units.find((u) => u.team === 'enemy');
        sdk.battle.spawnUnit({ cloneOfUnitId: hero.unitId, nearUnitId: hero.unitId, unitIdPrefix: 'mirror', tags: { 'engine.forceAI': true } });
        sdk.battle.setUnitTeam(foe.unitId, 'player');
        sdk.battle.setTag(foe.unitId, 'engine.forceAI', true);
        return st;
      });
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
      const base = mod.battles.find((b) => b.id === 'battle_village_spar')!;
      const battleDef = { ...base, enemies: [base.enemies[0], { ...base.enemies[0] }] };
      const st = createBattleState(battleDef, [createRoleInstance(protDef)], mod, null, rt);
      const mirror = st.units.find((u) => u.unitId.startsWith('mirror_'))!;
      expect(mirror).toBeDefined();
      expect(st.turnOrder).toContain(mirror.unitId);
      const turned = st.units.filter((u) => u.team === 'player' && u.tags?.[ENGINE_FORCE_AI_TAG] && !u.unitId.startsWith('mirror_'));
      expect(turned).toHaveLength(1);
      expect(isUnitAIControlled(turned[0], false)).toBe(true);
      const hero = st.units.find((u) => u.team === 'player' && !u.tags?.[ENGINE_FORCE_AI_TAG])!;
      expect(isUnitAIControlled(hero, false)).toBe(false);
      expect(isUnitAIControlled(hero, true)).toBe(true);
      expect(st.status).toBe('ongoing');
    } finally {
      rt.dispose();
    }
  });

  it('setBattleUnitTeam ignores unknown units and teams', () => {
    const { state } = setup();
    expect(setBattleUnitTeam(state, 'nobody', 'enemy')).toBe(false);
    const u = state.units[0];
    expect(setBattleUnitTeam(state, u.unitId, 'neutral' as 'enemy')).toBe(false);
    expect(setBattleUnitTeam(state, u.unitId, 'enemy')).toBe(true);
    expect(u.team).toBe('enemy');
  });
});

describe('battle action gating (G11)', () => {
  it('refuses actions a MOD hid or disabled for the active unit', async () => {
    const { mod, state } = setup();
    mod.scripts = script(`
      sdk.hook('ui.getBattleHudExtra', (ctx) => ({
        actions: [{ id: 'look', label: '查看敌人', actionApi: 'lookEnemies' }],
        hiddenActions: ctx.activeUnit && ctx.activeUnit.team === 'player' ? ['rest', 'wait'] : [],
        disabledActions: ['item'],
      }));
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const player = state.units.find((u) => u.team === 'player')!;
      const target = state.units.filter((u) => u.team === 'enemy')[0];
      expect([...getBlockedBattleActions(state, player, rt)].sort()).toEqual(['item', 'rest', 'wait']);
      const rest = executeRest(state, player.unitId, mod, () => 0.5, rt);
      expect(rest.ok).toBe(false);
      expect(deferTurnWait(state, player.unitId, mod, rt).deferred).toBe(false);
      const item = executeItemInBattle(state, player.unitId, 'thunder_dart', { col: target.col, row: target.row }, [{ itemId: 'thunder_dart', count: 1 }], mod, () => 0.5, rt);
      expect(item.result.ok).toBe(false);
      // Not blocked: martial arts.
      const hit = executeSkill(state, player.unitId, 'qingyun_sword', { col: target.col, row: target.row }, mod, () => 0.5, false, rt);
      expect(hit.ok).toBe(true);
      // Without the hook nothing is blocked.
      expect(executeRest(state, player.unitId, mod, () => 0.5, null).ok).toBe(true);
    } finally {
      rt.dispose();
    }
  });
});

describe('party select extra units (G8)', () => {
  it('adds extra units next to a party member before battle.onInit runs', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    mod.scripts = script(`
      sdk.hook('battle.onInit', (ctx, next) => {
        const st = next(ctx);
        const pet = st.units.find((u) => u.tags && u.tags.summon);
        if (pet) pet.role.attack = 777;
        return st;
      });
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
      const base = mod.battles.find((b) => b.id === 'battle_village_spar')!;
      const st = createBattleState(base, [createRoleInstance(protDef)], mod, null, rt, {
        extraUnits: [
          { characterId: 'lin_qingyu', nearCharacterId: protDef.id, controlledBy: 'ai', tags: { summon: 1 }, role: { level: 3 } },
          { characterId: 'tie_zhenshan' },
        ],
      });
      const hero = st.units.find((u) => u.role.characterId === protDef.id)!;
      const pet = st.units.find((u) => u.tags?.summon)!;
      expect(pet.team).toBe('player');
      expect(pet.role.level).toBe(3);
      expect(pet.role.attack).toBe(777);
      expect(pet.tags?.[ENGINE_FORCE_AI_TAG]).toBe(true);
      expect(Math.abs(pet.col - hero.col) + Math.abs(pet.row - hero.row)).toBe(1);
      const guest = st.units.find((u) => u.role.characterId === 'tie_zhenshan')!;
      expect(guest.team).toBe('player');
      expect(isUnitAIControlled(guest, false)).toBe(false);
      expect(st.turnOrder).toEqual(expect.arrayContaining([pet.unitId, guest.unitId]));
      const cells = new Set(st.units.map((u) => `${u.col},${u.row}`));
      expect(cells.size).toBe(st.units.length);
    } finally {
      rt.dispose();
    }
  });
});

describe('battle speed (G19)', () => {
  it('clamps, steps and scales animation time', () => {
    expect(clampBattleSpeed(9)).toBe(8);
    expect(clampBattleSpeed(5)).toBe(5);
    expect(clampBattleSpeed(0.1)).toBe(0.5);
    expect(clampBattleSpeed('abc')).toBe(1);
    expect(battleSpeedFactor(1)).toBe(1);
    expect(battleSpeedFactor(2)).toBeCloseTo(0.55);
    expect(battleSpeedFactor(4)).toBeCloseTo(0.3025);
    expect(battleSpeedFactor(0.5)).toBeCloseTo(1 / 0.55);
    expect(nextBattleSpeed(1)).toBe(2);
    expect(nextBattleSpeed(3)).toBe(1);
    expect(nextBattleSpeed(1.5, [0.5, 1, 4])).toBe(4);
    expect(nextBattleSpeed(3, [1, 2, 3, 5])).toBe(5);
    expect(nextBattleSpeed(5, [1, 2, 3, 5])).toBe(1);
  });

  it('routes sdk.battle.setSpeed / setSpeedSteps to the host, clamped', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    mod.scripts = script(`
      sdk.hook('battle.onInit', (ctx, next) => {
        sdk.battle.setSpeed(12);
        sdk.battle.setSpeedSteps([1, 1.5, 0.1]);
        sdk.battle.addLog('speed ' + sdk.battle.getSpeed());
        return next(ctx);
      });
    `);
    let speed = 1;
    let steps: number[] | null = null;
    const adapter: ModExtensionHostAdapter = {
      getMod: () => mod,
      getBattleSpeed: () => speed,
      setBattleSpeed: (s) => {
        speed = s;
      },
      setBattleSpeedSteps: (s) => {
        steps = s;
      },
    };
    const rt = await TsModRuntime.create(mod, adapter);
    try {
      const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
      const st = createBattleState(mod.battles[0], [createRoleInstance(protDef)], mod, null, rt);
      expect(speed).toBe(8);
      expect(steps).toEqual([1, 1.5, 0.5]);
      expect(st.logs).toContain('speed 8');
    } finally {
      rt.dispose();
    }
  });

  it('exposes sdk.battle.isAutoBattle() (Row 113)', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    mod.scripts = script(`
      sdk.hook('battle.onInit', (ctx, next) => {
        const s = next(ctx) ?? ctx.state;
        s.logs.push('auto=' + String(sdk.battle.isAutoBattle()));
        return s;
      });
    `);
    let auto = false;
    const adapter: ModExtensionHostAdapter = {
      getMod: () => mod,
      isAutoBattle: () => auto,
    };
    const rt = await TsModRuntime.create(mod, adapter);
    try {
      const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
      expect(createBattleState(mod.battles[0], [createRoleInstance(protDef)], mod, null, rt).logs).toContain('auto=false');
      auto = true;
      expect(createBattleState(mod.battles[0], [createRoleInstance(protDef)], mod, null, rt).logs).toContain('auto=true');
    } finally {
      rt.dispose();
    }
  });

  it('inherits charDef.items for enemies and lets low-HP enemy AI use medicine (Row 117)', () => {
    const healItem = {
      ...TEST_MOD.items[0],
      id: 'ai_heal_pill',
      name: '回春丹',
      type: 'consumable' as const,
      hpRestore: 200,
      mpRestore: 0,
      tiliRestore: 0,
      poisonRestore: 0,
    };
    const enemyChar = {
      ...TEST_MOD.characters.find((c) => c.id !== TEST_MOD.protagonistId)!,
      items: [{ itemId: 'ai_heal_pill', count: 2 }],
    };
    const mod: ModPackage = {
      ...TEST_MOD,
      items: [...TEST_MOD.items, healItem],
      characters: TEST_MOD.characters.map((c) => (c.id === enemyChar.id ? enemyChar : c)),
    };
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
    const battleDef = {
      ...mod.battles[0],
      enemies: [{ characterId: enemyChar.id }],
    };
    const st = createBattleState(battleDef, [createRoleInstance(protDef)], mod, null, null);
    const enemy = st.units.find((u) => u.team === 'enemy')!;
    expect(enemy.items).toEqual([{ itemId: 'ai_heal_pill', count: 2 }]);
    enemy.role.hp = Math.max(1, Math.floor(enemy.role.maxHp * 0.2));
    const decision = computeBestAIAction(st, enemy.unitId, mod, null);
    expect(decision.actionKind).toBe('item');
    expect(decision.itemId).toBe('ai_heal_pill');
    expect(decision.targetPos).toEqual(decision.moveTo ?? { col: enemy.col, row: enemy.row });
  });
});
