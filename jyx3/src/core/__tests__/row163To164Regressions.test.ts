import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyExpAndLevelUp, createRoleInstance, useItemOnRole } from '../rpg/roleLogic';
import { createBattleState, executeItemInBattle } from '../presets/classicWuxia/battleEngine';
import { hideLocalProjectPath, unhideLocalProjectPathOrDescendants } from '../../platform/localWorkspace';
import { listHiddenLocalProjectPaths } from '../../platform/storage';
import { TEST_MOD } from './fixtures/testModFixture';

describe('Row 163 — manual attackPoison, consumable gains, and hidden weapon parity', () => {
  it('adds poisonAttack and pindeGain when cultivating a manual (e.g. 含沙射影)', () => {
    const mod = structuredClone(TEST_MOD);
    const manual = {
      ...mod.items[2],
      id: 'hansha_test',
      name: '含沙射影',
      type: 'manual' as const,
      teachesSkillId: undefined,
      anqiGain: 3,
      poisonAttack: 2,
      pindeGain: 1,
      expNeeded: 50,
    };
    mod.items.push(manual);
    const role = createRoleInstance(mod.characters[0]);
    role.xiulianItemId = manual.id;
    role.attackPoison = 0;
    const beforePinde = role.pinde;

    const res = applyExpAndLevelUp(role, 100, mod);
    expect(res.role.attackPoison).toBe(2);
    expect(res.role.anqi).toBe(role.anqi + 3);
    expect(res.role.pinde).toBe(beforePinde + 1);
  });

  it('applies all permanent stat fields on consumables matching original UseItem', () => {
    const mod = structuredClone(TEST_MOD);
    const pill = {
      ...mod.items[0],
      id: 'all_stat_pill',
      name: '全能神丹',
      type: 'consumable' as const,
      consumable: true,
      poisonAttack: 5,
      healGain: 4,
      usePoisonGain: 3,
      dePoisonGain: 2,
      quanzhangGain: 6,
      wuxueGain: 7,
      grantsZuoyouhubo: true,
      setsMpType: 'harmony' as const,
    };
    mod.items.push(pill);
    const role = createRoleInstance(mod.characters[0]);
    const res = useItemOnRole(role, pill, mod);
    expect(res.ok).toBe(true);
    expect(res.role.attackPoison).toBe(role.attackPoison + 5);
    expect(res.role.heal).toBe(role.heal + 4);
    expect(res.role.usePoison).toBe(role.usePoison + 3);
    expect(res.role.dePoison).toBe(role.dePoison + 2);
    expect(res.role.quanzhang).toBe(role.quanzhang + 6);
    expect(res.role.wuxuechangshi).toBe(role.wuxuechangshi + 7);
    expect(res.role.zuoyouhubo).toBe(true);
    expect(res.role.mpType).toBe('harmony');
  });

  it('keeps negative hpRestore and poisonAttack on JYX2 hidden weapons in jyx2.json', () => {
    const jyx2Path = path.resolve(process.cwd(), 'public/mods/jyx2.json');
    if (fs.existsSync(jyx2Path)) {
      const jyx2 = JSON.parse(fs.readFileSync(jyx2Path, 'utf8'));
      const byId = new Map<string, { hpRestore: number; poisonAttack: number; type: string }>(
        jyx2.items.map((it: { id: string; hpRestore: number; poisonAttack: number; type: string }) => [
          it.id,
          it,
        ])
      );
      expect(byId.get('96')?.hpRestore).toBe(-30);
      expect(byId.get('101')?.hpRestore).toBe(-100);
      expect(byId.get('102')).toMatchObject({ type: 'hidden_weapon', hpRestore: -40, poisonAttack: 40 });
      expect(byId.get('105')).toMatchObject({ type: 'hidden_weapon', hpRestore: -80, poisonAttack: 80 });
    }

    const mod = structuredClone(TEST_MOD);
    const hw = {
      ...mod.items[0],
      id: 'heixue_needle',
      name: '黑血神针',
      type: 'hidden_weapon' as const,
      consumable: true,
      hpRestore: -80,
      poisonAttack: 80,
    };
    mod.items.push(hw);
    const hero = createRoleInstance(mod.characters[0]);
    hero.anqi = 50;
    const enemy = createRoleInstance(mod.characters[1]);
    enemy.antiPoison = 0;
    const b = createBattleState(
      {
        ...mod.battles[0],
        id: 'hw_test',
        name: '暗器测试',
        enemies: [{ characterId: enemy.characterId }],
        rewardExp: 0,
        rewardSilver: 0,
      },
      [hero],
      mod
    );
    const casterIdx = b.units.findIndex((u) => u.team === 'player');
    const caster = b.units[casterIdx];
    const target = b.units.find((u) => u.team === 'enemy')!;
    caster.col = 1;
    caster.row = 1;
    target.col = 2;
    target.row = 1;
    target.role.antiPoison = 0;
    b.activeUnitIndex = casterIdx;
    b.turnOrder = [caster.unitId, target.unitId];
    const act = executeItemInBattle(
      b,
      caster.unitId,
      hw.id,
      { col: target.col, row: target.row },
      [{ itemId: hw.id, count: 1 }],
      mod,
      () => 0
    );
    expect(act.result.ok).toBe(true);
    const afterTarget = act.result.state.units.find((u) => u.unitId === target.unitId)!;
    expect(afterTarget.role.hp).toBeLessThan(target.role.hp);
    expect(afterTarget.role.poison).toBeGreaterThan(0);
  });
});

describe('Row 164 — local workspace hidden-path descendant cleanup', () => {
  it('unhides a directory and all nested project paths under it', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const mem = new Map<string, string>();
    const localStorageMock = {
      get length() {
        return mem.size;
      },
      clear: () => mem.clear(),
      getItem: (k: string) => mem.get(k) ?? null,
      key: (i: number) => Array.from(mem.keys())[i] ?? null,
      removeItem: (k: string) => {
        mem.delete(k);
      },
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    (globalThis as { window?: unknown }).window = { localStorage: localStorageMock };
    try {
      const root = 'D:\\test_mods_root_row164';
      const child = `${root}\\jy_ry_mod_2`;
      const other = 'D:\\other_mod_row164';
      hideLocalProjectPath(child);
      hideLocalProjectPath(other);
      expect(listHiddenLocalProjectPaths().length).toBeGreaterThanOrEqual(2);

      unhideLocalProjectPathOrDescendants(root);
      const remaining = listHiddenLocalProjectPaths();
      expect(remaining.some((p: string) => p.toLowerCase().includes('jy_ry_mod_2'))).toBe(false);
      expect(remaining.some((p: string) => p.toLowerCase().includes('other_mod_row164'))).toBe(true);
      unhideLocalProjectPathOrDescendants(other);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
