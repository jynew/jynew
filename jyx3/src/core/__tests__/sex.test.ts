import { afterEach, describe, expect, it } from 'vitest';
import { CharacterDefSchema } from '../schema/modSchema';
import { RoleInstanceSchema } from '../schema/saveSchema';
import { setModRulesSource } from '../rules/modRules';
import { matchesNeedSexual, migrateSaveSexes, normalizeSex, sexIdOfKind, sexKind } from '../rpg/sex';
import { canUseItem } from '../rpg/roleLogic';
import { createRoleInstance } from '../rpg/roleLogic';

const baseChar = { id: '1', name: '甲' };

describe('int sex', () => {
  afterEach(() => setModRulesSource(() => undefined));

  it('migrates the old string values in MOD data and saves', () => {
    expect(CharacterDefSchema.parse({ ...baseChar, sex: 'female' }).sex).toBe(1);
    expect(CharacterDefSchema.parse({ ...baseChar }).sex).toBe(0);
    expect(CharacterDefSchema.parse({ ...baseChar, sex: 2 }).sex).toBe(2);
    const saved = { ...createRoleInstance(CharacterDefSchema.parse(baseChar)), sex: 'eunuch' };
    const role = RoleInstanceSchema.parse(saved);
    expect(role.sex).toBe(2);
    expect(normalizeSex('3')).toBe(3);
    const old = { party: [{ sex: 'female' }], allRoles: { a: { sex: 'eunuch' }, b: { sex: 0 } } };
    const migrated = migrateSaveSexes(old);
    expect(migrated.party[0].sex).toBe(1);
    expect(migrated.allRoles.a.sex).toBe(2);
    expect(migrateSaveSexes(migrated)).toBe(migrated);
  });

  it('uses the MOD sex list for kinds and needSexual', () => {
    setModRulesSource(() => ({
      sexes: [
        { id: 1, name: '男', kind: 'male' },
        { id: 2, name: '女', kind: 'female' },
        { id: 3, name: '妖' },
      ],
    }));
    expect(sexKind(1)).toBe('male');
    expect(sexKind(2)).toBe('female');
    expect(sexKind(3)).toBe('other');
    expect(sexIdOfKind('eunuch')).toBeUndefined();
    expect(matchesNeedSexual(2, 2)).toBe(true);
    expect(matchesNeedSexual(1, [2, 3])).toBe(false);
    expect(matchesNeedSexual(1, undefined)).toBe(true);
  });

  it('blocks items whose needSexual does not match', () => {
    const def = CharacterDefSchema.parse({ ...baseChar, sex: 0 });
    const role = createRoleInstance(def);
    const item = { id: 'k', name: '秘籍', type: 'manual', needSexual: 1 } as never;
    expect(canUseItem(role, item).ok).toBe(false);
    expect(canUseItem({ ...role, sex: 1 }, item).ok).toBe(true);
  });
});
