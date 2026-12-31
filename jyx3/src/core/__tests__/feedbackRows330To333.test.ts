import { describe, expect, it } from 'vitest';
import type { Command } from '../navigation/controller';
import {
  createBattleState,
  executeSkill,
} from '../presets/classicWuxia/battleEngine';
import { createRoleInstance } from '../presets/classicWuxia/roleLogic';
import { TsModRuntime } from '../runtime/tsModRuntime';
import { SceneVfxEmitterSchema, type ModPackage, type SkillDef } from '../schema/modSchema';
import { resolveSceneObjectStateMap } from '../../engine/WuxiaEngine';
import { SceneVfxSystem } from '../../engine/pipeline/SceneVfxSystem';
import { TEST_MOD } from './fixtures/testModFixture';

describe('Row 330: GasWalls1 ancestor-true propagation for NavMeshObstacles', () => {
  it('propagates ancestor true ONLY when propagateAncestorTrue is enabled', () => {
    const states: Record<string, boolean> = {
      '21:GasWalls/Wall': false,
      '21:GasWalls1/Wall': true,
      '21:GasWalls1/Wall/Wall (3)': false,
    };

    // Ancestor false disables child in both modes
    expect(resolveSceneObjectStateMap(states, '21', ['Level/GasWalls/Wall/Wall1'])).toBe(false);
    expect(
      resolveSceneObjectStateMap(states, '21', ['Level/GasWalls/Wall/Wall1'], undefined, {
        propagateAncestorTrue: true,
      })
    ).toBe(false);

    // Without propagateAncestorTrue, NPC/portal semantics remain unchanged
    expect(resolveSceneObjectStateMap(states, '21', ['Level/GasWalls1/Wall/Wall (0)'])).toBeUndefined();

    // With propagateAncestorTrue, GasWalls1/Wall = true activates child obstacles
    expect(
      resolveSceneObjectStateMap(states, '21', ['Level/GasWalls1/Wall/Wall (0)'], undefined, {
        propagateAncestorTrue: true,
      })
    ).toBe(true);

    // Explicit child false overrides ancestor true
    expect(
      resolveSceneObjectStateMap(states, '21', ['Level/GasWalls1/Wall/Wall (3)'], undefined, {
        propagateAncestorTrue: true,
      })
    ).toBe(false);

    // Must NOT leak onto sibling prefix GasWalls1 (1)/Wall (0)
    expect(
      resolveSceneObjectStateMap(states, '21', ['Level/GasWalls1 (1)/Wall (0)'], undefined, {
        propagateAncestorTrue: true,
      })
    ).toBeUndefined();
  });
});

describe('Row 331: Hook-swapped skill extraCast skips redundant range & learned checks', () => {
  it('allows zuoyouhubo 2nd strike for both learned and unlearned shorter-range swapped skills', async () => {
    for (const includeLearned of [true, false]) {
      const mod: ModPackage = structuredClone(TEST_MOD);
      const baseSkill = mod.skills.find((s) => s.id === 'basic_fist') as SkillDef;
      mod.skills.push(
        {
          ...structuredClone(baseSkill),
          id: 'wuxiang_test',
          name: '无相测试',
          coverType: 'POINT',
          castRange: 5,
          coverSize: 1,
          mpCost: 0,
          tiliCost: 0,
        },
        {
          ...structuredClone(baseSkill),
          id: 'short_test',
          name: '短手测试',
          coverType: 'POINT',
          castRange: 1,
          coverSize: 1,
          mpCost: 0,
          tiliCost: 0,
        }
      );
      mod.scripts = {
        index: `
          import { defineMod } from 'jyx3';
          export default defineMod((sdk) => {
            sdk.hook('battle.beforeSkillCast', (ctx) => {
              if (ctx.skillId === 'wuxiang_test' && !ctx.isExtraCast) {
                return { skillId: 'short_test' };
              }
            });
            sdk.hook('battle.canDoubleAttack', () => true);
          });
        `,
      };

      const runtime = await TsModRuntime.create(mod);

      const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
      const battleDef = mod.battles.find((b) => b.id === 'battle_village_spar')!;
      const state = createBattleState(battleDef, [createRoleInstance(protDef)], mod);
      const player = state.units.find((u) => u.team === 'player')!;
      const enemy = state.units.find((u) => u.team === 'enemy')!;
      enemy.col = player.col + 4;
      enemy.row = player.row;
      player.role.hp = 9999;
      player.role.maxHp = 9999;
      player.role.mp = 500;
      player.role.maxMp = 500;
      player.role.tili = 100;
      player.role.zuoyouhubo = true;
      player.role.skills = [{ skillId: 'wuxiang_test', level: 1, exp: 0 }];
      if (includeLearned) {
        player.role.skills.push({ skillId: 'short_test', level: 1, exp: 0 });
      }
      enemy.role.hp = 9999;
      enemy.role.maxHp = 9999;
      state.activeUnitIndex = state.turnOrder.indexOf(player.unitId);

      // Strike 1 swaps wuxiang_test -> short_test at distance 4
      const r1 = executeSkill(
        state,
        player.unitId,
        'wuxiang_test',
        { col: enemy.col, row: enemy.row },
        mod,
        () => 0.1,
        false,
        runtime
      );
      expect(r1.ok, `includeLearned=${includeLearned} strike 1`).toBe(true);
      expect(r1.extraCast?.skillId).toBe('short_test');

      // Strike 2 (isExtraCast = true) must succeed despite distance 4 > short_test.castRange (1)
      const r2 = executeSkill(
        r1.state,
        player.unitId,
        r1.extraCast!.skillId,
        r1.extraCast!.targetPos,
        mod,
        () => 0.1,
        true,
        runtime
      );
      expect(r2.ok, `includeLearned=${includeLearned} strike 2: ${r2.reason ?? ''}`).toBe(true);
    }
  });
});

describe('Row 332: Battle Z-key toggleFocus command contract', () => {
  it('defines toggleFocus as a valid navigation Command', () => {
    const cmd: Command = 'toggleFocus';
    expect(cmd).toBe('toggleFocus');
  });
});

describe('Row 333: bees VFX emitter & hiddenByDefault visibility', () => {
  it('parses bees emitter with hiddenByDefault and toggles visibility cleanly', () => {
    const parsed = SceneVfxEmitterSchema.parse({
      id: 'chongyanggong_bees',
      kind: 'bees',
      position: { x: -24.78, y: 1.35, z: 20.62 },
      targetNodePath: 'Level/NPC/Bee',
      hiddenByDefault: true,
      color: '#ffe8a3',
      opacity: 0.92,
      size: 0.24,
      speed: 1.8,
      spread: 1.8,
      maxParticles: 42,
    });
    expect(parsed.kind).toBe('bees');
    expect(parsed.hiddenByDefault).toBe(true);

    const vfx = new SceneVfxSystem([parsed]);
    expect(vfx.getEmitterIds()).toEqual(['chongyanggong_bees']);
    expect(vfx.isEmitterVisible('chongyanggong_bees')).toBe(false);

    vfx.setEmitterVisible('chongyanggong_bees', true);
    expect(vfx.isEmitterVisible('chongyanggong_bees')).toBe(true);

    vfx.update(0.05, null);
    vfx.setEmitterVisible('chongyanggong_bees', false);
    expect(vfx.isEmitterVisible('chongyanggong_bees')).toBe(false);
    vfx.dispose();
  });
});
