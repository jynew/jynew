import { afterEach, describe, expect, it } from 'vitest';
import { CLASSIC_RULES, getModRules, resolveModRules, setModRulesSource } from '../rules/modRules';
import { limitRoleAttrs } from '../presets/classicWuxia/roleLogic';
import { calMaxLevelByMp } from '../presets/classicWuxia/battleEngine';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import { ModPackageSchema, type ModRules } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';
import { createBlankMod } from '../../data/blankMod';
import { TsModRuntime } from '../runtime/tsModRuntime';
import { mergeModRules, SAVE_RULES_KEY } from '../rules/modRules';
import type { RoleInstance } from '../schema/saveSchema';

function role(overrides: Partial<RoleInstance> = {}): RoleInstance {
  return {
    characterId: '1', name: '甲', title: '', portraitId: '0', modelStyle: 'hero', sex: 'male',
    level: 1, exp: 0, hp: 500, maxHp: 5000, mp: 10, maxMp: 10, mpType: 'harmony', tili: 300,
    hurt: 0, poison: 0, attack: 400, defence: 20, qinggong: 30, iq: 50, heal: 0, usePoison: 0,
    dePoison: 0, antiPoison: 0, quanzhang: 250, yujian: 0, shuadao: 0, qimen: 0, anqi: 0,
    wuxuechangshi: 0, pinde: 50, shengwang: 0, attackPoison: 0, zuoyouhubo: false, hpInc: 10,
    skills: [], expForItem: 0, expForMakeItem: 0,
    ...overrides,
  };
}

afterEach(() => setModRulesSource(() => undefined));

describe('MOD rules (engine limits)', () => {
  it('keeps the classic limits when a MOD declares none', () => {
    expect(getModRules()).toBe(CLASSIC_RULES);
    const out = limitRoleAttrs(role());
    expect([out.maxHp, out.attack, out.quanzhang, out.tili]).toEqual([999, 100, 100, 100]);
    expect(calMaxLevelByMp(9999, 15, 0)).toBe(10);
  });

  it('declares battle speed presets (rules.battleSpeedSteps, up to 8×)', () => {
    expect(CLASSIC_RULES.battleSpeedSteps).toBeNull();
    expect(resolveModRules({ battleSpeedSteps: [1, 2, 3, 5] }).battleSpeedSteps).toEqual([1, 2, 3, 5]);
    expect(ModPackageSchema.shape.rules.safeParse({ battleSpeedSteps: [1, 5] }).success).toBe(true);
    expect(ModPackageSchema.shape.rules.safeParse({ battleSpeedSteps: [1, 9] }).success).toBe(false);
    expect(ModPackageSchema.shape.rules.safeParse({ battleSpeedSteps: [] }).success).toBe(false);
  });

  it('raises attribute and skill level caps from the active MOD', () => {
    const rules: ModRules = { maxSkillLevel: 15, maxTeamSize: 10, attrCaps: { maxHp: 9999, attack: 999, tili: 200 } };
    setModRulesSource(() => rules);
    expect(getModRules().maxTeamSize).toBe(10);
    expect(getModRules().maxBattlePartySize).toBe(CLASSIC_RULES.maxBattlePartySize);
    const out = limitRoleAttrs(role());
    expect([out.maxHp, out.attack, out.quanzhang, out.tili]).toEqual([5000, 400, 100, 200]);
    expect(calMaxLevelByMp(9999, 15, 0)).toBe(15);
    // The resolved value is cached until the MOD's rules object changes.
    expect(getModRules()).toBe(getModRules());
    expect(resolveModRules({ attrCaps: { iq: 300 } }).attrCaps.iq).toBe(300);
  });

  it('round-trips through mod.manifest.json and validates', () => {
    const mod = { ...structuredClone(TEST_MOD), rules: { maxSkillLevel: 15, attrCaps: { attack: 999 } } };
    const files = serializeModToProjectFiles(mod);
    expect(JSON.parse(files['mod.manifest.json']).rules).toEqual({ maxSkillLevel: 15, attrCaps: { attack: 999 } });
    const back = deserializeProjectFilesToMod(files);
    expect(back.ok && back.mod.rules).toEqual({ maxSkillLevel: 15, attrCaps: { attack: 999 } });
    expect(ModPackageSchema.safeParse({ ...mod, rules: { attrCaps: { nonsense: 5 } } }).success).toBe(false);
  });

  it('lets a MOD script override the limits for one save (e.g. per difficulty)', async () => {
    const mod = createBlankMod();
    mod.rules = { maxSkillLevel: 12, attrCaps: { attack: 300 } };
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('SetHard', () => {
            sdk.state.setRules({ maxSkillLevel: 15, maxTeamSize: 12, attrCaps: { defence: 500 } });
            return sdk.state.getRules().maxSkillLevel;
          });
          sdk.api.register('Reset', () => sdk.state.setRules(null));
          sdk.api.register('Bad', () => sdk.state.setRules({ maxTeamSize: -3 }));
        });
      `,
    };
    const modData: Record<string, unknown> = {};
    // The store merges MOD rules with the save's overrides; mirror that here.
    setModRulesSource(() => mergeModRules(mod.rules, modData[SAVE_RULES_KEY] as ModRules | undefined));
    const rt = await TsModRuntime.create(mod, {
      getMod: () => mod,
      getModData: (k) => modData[k],
      setModData: (k, v) => {
        if (v === undefined) delete modData[k];
        else modData[k] = v;
      },
    });
    try {
      expect(getModRules().maxSkillLevel).toBe(12);
      expect(await rt.callCustomApi('SetHard', [])).toBe(15);
      const rules = getModRules();
      expect([rules.maxTeamSize, rules.attrCaps.attack, rules.attrCaps.defence]).toEqual([12, 300, 500]);
      await expect(rt.callCustomApi('Bad', [])).rejects.toThrow();
      expect(getModRules().maxTeamSize).toBe(12);
      await rt.callCustomApi('Reset', []);
      expect(modData[SAVE_RULES_KEY]).toBeUndefined();
      expect(getModRules().maxSkillLevel).toBe(12);
    } finally {
      rt.dispose();
    }
  });
});
