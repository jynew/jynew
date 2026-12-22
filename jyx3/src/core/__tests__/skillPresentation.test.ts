import { afterEach, describe, expect, it } from 'vitest';
import { findSceneSkinModel, setModelProfileSource } from '../../assets/modelProfiles';
import { createBattleState, executeSkill, getCastableTargets } from '../presets/classicWuxia/battleEngine';
import { createRoleInstance } from '../presets/classicWuxia/roleLogic';
import { TsModRuntime } from '../runtime/tsModRuntime';
import { SkillLevelEntrySchema } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

function setup() {
  const mod = structuredClone(TEST_MOD);
  const base = mod.battles.find((b) => b.id === 'battle_village_spar')!;
  const state = createBattleState(base, [createRoleInstance(mod.characters.find((c) => c.id === mod.protagonistId)!)], mod);
  const player = state.units.find((u) => u.team === 'player')!;
  const target = state.units.find((u) => u.team === 'enemy')!;
  Object.assign(target, { col: player.col + 1, row: player.row });
  player.role.mp = player.role.maxMp = 200;
  state.activeUnitIndex = state.turnOrder.indexOf(player.unitId);
  return { mod, state, player, target };
}

describe('damage popup colour and scale from hooks', () => {
  it.each([
    [`popupColor: '#FFC21A', popupScale: 1.4`, { color: '#FFC21A', scale: 1.4 }],
    [`popupColor: '#FFC21A', popupScale: 99`, { color: '#FFC21A', scale: 2.5 }],
    [`popupColor: 7, popupScale: 'x'`, { color: undefined, scale: undefined }],
  ])('%s', async (fields, expected) => {
    const { mod, state, player, target } = setup();
    mod.scripts = {
      index: `import { defineMod } from 'jyx3';
        export default defineMod((sdk) => { sdk.hook('battle.calcSkillDamage', () => ({ damage: 10, ${fields} } as any)); });`,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const res = executeSkill(state, player.unitId, 'qingyun_sword', { col: target.col, row: target.row }, mod, () => 0.5, false, rt);
      const popup = res.state.lastPopups.find((p) => p.text === '-10')!;
      expect({ color: popup.color, scale: popup.scale }).toEqual(expected);
    } finally {
      rt.dispose();
    }
  });
});

describe('zero-range skills', () => {
  it('accepts range 0 per level and only offers the caster\'s own cell', () => {
    expect(SkillLevelEntrySchema.safeParse({ power: 1, castRange: 0, coverSize: 1 }).success).toBe(true);
    const { mod, state, player } = setup();
    const skill = { ...mod.skills.find((s) => s.id === 'qingyun_sword')!, coverType: 'POINT' as const, castRange: 0, levels: undefined };
    expect(getCastableTargets(player, skill, state.grid, 1)).toEqual([expect.objectContaining({ col: player.col, row: player.row })]);
  });
});

describe('sceneSkins', () => {
  afterEach(() => setModelProfileSource(() => undefined));
  it('finds the stand-in by any skin name, and only when it has a motion rig', () => {
    setModelProfileSource(() => ({
      'a.glb': { sceneSkins: ['Skin_A'] },
      'b.glb': { motionRig: 'Heyunduo', sceneSkins: ['Skin_B'] },
    }));
    expect(findSceneSkinModel(['other', 'skin_b'])).toBe('b.glb');
    expect(findSceneSkinModel(['Skin_A'])).toBeUndefined();
    expect(findSceneSkinModel([])).toBeUndefined();
  });
});
