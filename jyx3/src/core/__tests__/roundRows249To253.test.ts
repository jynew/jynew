import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  applyEnemyRoleOverride,
  computeBestAIAction,
  createBattleState,
  executeSkill,
} from '../battle/battleEngine';
import { createRoleInstance, getEffectiveStats, buildItemMap } from '../rpg/roleLogic';
import { closestPointOnBoxXZ } from '../../engine/WuxiaEngine';
import type { BattleDef, ModPackage, SkillDef } from '../schema/modSchema';
import type { RoleInstance } from '../schema/saveSchema';
import type { CoreHookInvoker } from '../extensions/coreHookTypes';
import { createBlankMod } from '../../data/blankMod';

function makeMod(): ModPackage {
  const mod = createBlankMod();
  const baseSkill: SkillDef = {
    id: '1033',
    name: '参合指',
    category: 'qimen',
    coverType: 'RECT',
    castRange: 5,
    coverSize: 4,
    mpCost: 10,
    tiliCost: 3,
    basePower: 1200,
    levelBonus: 0,
    poisonPower: 0,
    healPower: 0,
    detoxPower: 0,
    vfxStyle: 'palm',
    description: '',
    damageType: 0,
    levels: Array.from({ length: 10 }, () => ({
      power: 1200,
      castRange: 5,
      coverSize: 4,
      addMp: 0,
      killMp: 0,
    })),
  };
  const weaponSkill: SkillDef = {
    id: '1258',
    name: '天幻星辰',
    category: 'qimen',
    coverType: 'RECT',
    castRange: 7,
    coverSize: 5,
    mpCost: 10,
    tiliCost: 3,
    basePower: 1,
    levelBonus: 0,
    poisonPower: 0,
    healPower: 0,
    detoxPower: 0,
    vfxStyle: 'palm',
    description: '',
    damageType: 0,
    levels: Array.from({ length: 10 }, () => ({
      power: 1,
      castRange: 7,
      coverSize: 5,
      addMp: 0,
      killMp: 0,
    })),
  };
  const shadowSkill: SkillDef = {
    id: '1364',
    name: '星辰化影',
    category: 'heal',
    coverType: 'POINT',
    castRange: 0,
    coverSize: 1,
    mpCost: 0,
    tiliCost: 4,
    basePower: 0,
    levelBonus: 0,
    poisonPower: 0,
    healPower: 60,
    detoxPower: 0,
    vfxStyle: 'golden_heal',
    description: '',
    damageType: 4,
    levels: Array.from({ length: 10 }, () => ({
      power: 0,
      castRange: 0,
      coverSize: 1,
      addMp: 0,
      killMp: 0,
    })),
  };
  mod.skills.push(baseSkill, weaponSkill, shadowSkill);
  mod.items.push(
    {
      id: '2232',
      name: '天幻参合指',
      iconId: '0',
      type: 'weapon',
      price: 0,
      description: '专属武器',
      attack: 100,
      defence: 0,
      qinggong: 0,
      maxHp: 0,
      maxMp: 0,
      hpRestore: 0,
      mpRestore: 0,
      tiliRestore: 0,
      hurtRestore: 0,
      poisonRestore: 0,
      poisonAttack: 0,
      expNeeded: 0,
      consumable: false,
    },
    {
      id: '13',
      name: '九花玉露丸',
      iconId: '0',
      type: 'consumable',
      price: 100,
      description: '',
      attack: 0,
      defence: 0,
      qinggong: 0,
      maxHp: 0,
      maxMp: 0,
      hpRestore: 500,
      mpRestore: 0,
      tiliRestore: 0,
      hurtRestore: 0,
      poisonRestore: 0,
      poisonAttack: 0,
      expNeeded: 0,
      consumable: true,
    },
    {
      id: '19',
      name: '生生造化丹',
      iconId: '0',
      type: 'consumable',
      price: 200,
      description: '',
      attack: 0,
      defence: 0,
      qinggong: 0,
      maxHp: 0,
      maxMp: 0,
      hpRestore: 999,
      mpRestore: 999,
      tiliRestore: 0,
      hurtRestore: 0,
      poisonRestore: 0,
      poisonAttack: 0,
      expNeeded: 0,
      consumable: true,
    }
  );
  const hero = mod.characters[0];
  hero.id = '0';
  hero.maxHp = 5000;
  hero.maxMp = 3000;
  hero.attack = 300;
  hero.defence = 200;
  hero.qinggong = 100;
  hero.skills = [{ skillId: '1033', level: 10 }];

  mod.characters.push(
    {
      ...hero,
      id: '56',
      name: '黄蓉',
      level: 1,
      maxHp: 50,
      maxMp: 36,
      attack: 25,
      defence: 25,
      qinggong: 30,
      skills: [{ skillId: '1033', level: 2 }],
      items: [{ itemId: '13', count: 5 }],
    },
    {
      ...hero,
      id: '603',
      name: '慕容龙城',
      level: 30,
      maxHp: 9999,
      maxMp: 9999,
      attack: 999,
      defence: 800,
      qinggong: 999,
      weaponId: '2232',
      skills: [
        { skillId: '1258', level: 10 },
        { skillId: '1033', level: 10 },
        { skillId: '1364', level: 10 },
      ],
      items: [],
    }
  );
  return mod;
}

function makeBattleDef(id: string, enemyIds: string[]): BattleDef {
  return {
    id,
    name: `测试战斗_${id}`,
    sceneId: 'scene_0',
    bgmId: '0',
    maxPartySize: 6,
    canRetreat: true,
    rewardExp: 100,
    rewardSilver: 0,
    rewardItems: [],
    enemies: enemyIds.map((characterId) => ({ characterId })),
    battleGrid: {
      cols: 12,
      rows: 10,
      cellSize: 2.2,
      originX: -12,
      originZ: -10,
      cells: {
        '2,5': 'player_spawn',
        '8,5': 'enemy_spawn',
        '8,6': 'enemy_spawn',
      },
      playerSpawnOrder: [{ col: 2, row: 5 }],
      enemySpawnOrder: [
        { col: 8, row: 5 },
        { col: 8, row: 6 },
      ],
    },
  };
}

describe('Rows 249-253 regressions', () => {
  it('Row 251: closestPointOnBoxXZ computes surface proximity across wide rectangular wall carvings', () => {
    const center = { x: 106.61, z: 44.2 };
    const halfExtents = { x: 2.415, z: 1.0 };
    // Player standing near the left end of the 5m wall painting (far from center x=106.61)
    const left = closestPointOnBoxXZ(104.5, 45.6, center, halfExtents);
    expect(left.x).toBeCloseTo(104.5, 3);
    expect(left.z).toBeCloseTo(45.2, 3);
    expect(left.dist).toBeCloseTo(0.4, 3);
    // Player standing inside the box has 0 distance
    const inside = closestPointOnBoxXZ(106.0, 44.5, center, halfExtents);
    expect(inside.dist).toBe(0);
  });

  it('Row 252: battle enemies use live runtime allRoles, recover cleanly, clone independently, and respect live NPC items', () => {
    const mod = makeMod();
    const heroRole = createRoleInstance(mod.characters.find((c) => c.id === '0')!);
    // Simulated Huang Rong after leveling up in party then leaving into allRoles (injured/poisoned)
    const grownHuangRong: RoleInstance = {
      ...createRoleInstance(mod.characters.find((c) => c.id === '56')!),
      level: 30,
      maxHp: 3200,
      hp: 120,
      maxMp: 2800,
      mp: 10,
      tili: 20,
      hurt: 40,
      poison: 35,
      attack: 480,
      defence: 420,
      skills: [
        { skillId: '1033', level: 10, exp: 0 },
        { skillId: '1258', level: 10, exp: 0 },
      ],
    };
    const allRoles: Record<string, RoleInstance> = { '56': grownHuangRong };
    // Duplicate enemy IDs + live NPC item override (static 13x5 was claimed on join, 19x2 added via NPCGetItem)
    const battleDef = makeBattleDef('1012', ['56', '56']);
    const state = createBattleState(battleDef, [heroRole], mod, null, null, {
      allRoles,
      roleItems: { '56': [{ itemId: '19', count: 2 }] },
    });

    const enemies = state.units.filter((u) => u.team === 'enemy');
    expect(enemies).toHaveLength(2);
    for (const enemy of enemies) {
      expect(enemy.role.level).toBe(30);
      expect(enemy.role.attack).toBe(480);
      expect(enemy.role.defence).toBe(420);
      expect(enemy.role.skills.map((s) => s.skillId)).toEqual(['1033', '1258']);
      // Automatically recovered at battle start
      expect(enemy.role.hp).toBe(3200);
      expect(enemy.role.mp).toBe(2800);
      expect(enemy.role.tili).toBe(100);
      expect(enemy.role.hurt).toBe(0);
      expect(enemy.role.poison).toBe(0);
      expect(enemy.items).toEqual([{ itemId: '19', count: 2 }]);
    }

    // Mutating one enemy copy must neither affect the sibling enemy nor pollute allRoles
    enemies[0].role.hp = 1;
    enemies[0].role.skills[0].level = 1;
    expect(enemies[1].role.hp).toBe(3200);
    expect(enemies[1].role.skills[0].level).toBe(10);
    expect(allRoles['56'].hp).toBe(120);
    expect(allRoles['56'].skills[0].level).toBe(10);
  });

  it('Row 252: applyEnemyRoleOverride clears equipment on explicit null/undefined while preserving when omitted', () => {
    const mod = makeMod();
    const base = createRoleInstance(mod.characters.find((c) => c.id === '603')!);
    expect(base.weaponId).toBe('2232');

    const preserved = applyEnemyRoleOverride(base, { attack: 1200 });
    expect(preserved.weaponId).toBe('2232');

    const clearedNull = applyEnemyRoleOverride(base, { weaponId: null });
    expect(clearedNull.weaponId).toBeUndefined();

    const clearedUndef = applyEnemyRoleOverride(base, { weaponId: undefined });
    expect(clearedUndef.weaponId).toBeUndefined();
  });

  it('Row 253: AI shortlist evaluates every attack skill and includes battle.getExtraAttack so weapon-matched power=1 skills win', () => {
    const mod = makeMod();
    const heroRole = createRoleInstance(mod.characters.find((c) => c.id === '0')!);
    const battleDef = makeBattleDef('1239', ['603']);
    const state = createBattleState(battleDef, [heroRole], mod, null, null);
    const boss = state.units.find((u) => u.team === 'enemy')!;
    const player = state.units.find((u) => u.team === 'player')!;
    // Ensure high HP so neither skill triggers one-shot cap tie
    player.role.maxHp = 50000;
    player.role.hp = 50000;

    const hookMap: Record<string, (ctx: any, fallback: (c: any) => any) => any> = {
      'battle.getExtraAttack': (ctx) =>
        ctx.weapon?.id === '2232' && ctx.skill?.id === '1258' ? 2499 : 0,
      'battle.calcSkillDamage': (ctx) => ({
        damage: ctx.skill?.id === '1258' ? 4200 : 1800,
      }),
      'battle.calcSkillSupport': () => ({ hp: 0 }),
    };
    const hooks = {
      hasHook: (name: string) => name in hookMap,
      invokeHookSync: (name: string, ctx: any, fallback: (c: any) => any) =>
        name in hookMap ? hookMap[name](ctx, fallback) : fallback(ctx),
      emitHookSync: () => undefined,
      invokeAsyncHook: async () => undefined,
    } as unknown as CoreHookInvoker;

    const decision = computeBestAIAction(state, boss.unitId, mod, hooks);
    expect(decision.actionKind).toBe('skill');
    expect(decision.skillId).toBe('1258');
  });

  it('Row 253: non-healing calcSkillSupport (shadow/buff skill) does not log 0-HP heal text', () => {
    const mod = makeMod();
    const heroRole = createRoleInstance(mod.characters.find((c) => c.id === '0')!);
    const battleDef = makeBattleDef('1239', ['603']);
    const state = createBattleState(battleDef, [heroRole], mod, null, null);
    const boss = state.units.find((u) => u.team === 'enemy')!;

    const hooks = {
      hasHook: (name: string) => name === 'battle.calcSkillSupport',
      invokeHookSync: (name: string, ctx: any, fallback: (c: any) => any) =>
        name === 'battle.calcSkillSupport' ? { hp: 0 } : fallback(ctx),
      emitHookSync: () => undefined,
      invokeAsyncHook: async () => undefined,
    } as unknown as CoreHookInvoker;

    const res = executeSkill(state, boss.unitId, '1364', { col: boss.col, row: boss.row }, mod, Math.random, false, hooks);
    expect(res.ok).toBe(true);
    expect(res.state.logs.some((l) => l.includes('恢复 0 生命'))).toBe(false);
    expect(res.state.logs.some((l) => l.includes('星辰化影'))).toBe(true);
    expect(res.state.lastPopups.some((p) => p.text.includes('医疗+0'))).toBe(false);
  });

  it('Row 253: RoleSheet and battle CSS keep stat bonus suffixes inline without forcing a line break', () => {
    const roleSheetCss = readFileSync(resolve(__dirname, '../../ui/game/RoleSheet.css'), 'utf8');
    const battleCss = readFileSync(resolve(__dirname, '../../ui/game/battle.css'), 'utf8');
    expect(roleSheetCss).toMatch(/\.role-sheet-attrs\s*>\s*div\s*>\s*b\s+small\s*\{[^}]*display:\s*inline/s);
    expect(battleCss).toMatch(/\.tactical-card\s*>\s*small\s*\{/);
    expect(battleCss).not.toMatch(/\.tactical-card\s+small\s*\{/);
    expect(battleCss).toMatch(/\.inspect-gear\s*\{/);
    // Also sanity-check effective stats include equipped weapon attack (+100 for 2232)
    const mod = makeMod();
    const boss = createRoleInstance(mod.characters.find((c) => c.id === '603')!);
    const eff = getEffectiveStats(boss, buildItemMap(mod));
    expect(eff.attack).toBe(1099);
  });
});
