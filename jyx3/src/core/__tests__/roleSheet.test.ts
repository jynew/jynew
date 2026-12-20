import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { isKnownCoreHook } from '../extensions/coreHookRegistry';
import { TsModRuntime } from '../runtime';
import type { ModPackage } from '../schema/modSchema';
import { nextSheetPage, sheetAttrs, sheetPages, sheetSkillViews } from '../../ui/game/roleSheetLogic';

function modWithEntry(source: string): ModPackage {
  const mod = createBlankMod();
  mod.scripts = { index: source };
  return mod;
}

describe('MOD role sheet (ui.getRolePanelExtra / ui.getBattleInspectExtra)', () => {
  it('keeps well-formed attrs, pages and skill views', () => {
    const extra = {
      attrs: [{ label: '攻击', value: 100, suffix: '+20' }, { label: '', wide: true }, null as never, { value: 3 } as never],
      tabs: [{ id: 'p', title: '被动', lines: ['a'] }, { title: 'x' } as never],
      skillViews: [{ id: 'type', label: '类型', cells: { s1: '拳掌' } }, { label: 'bad' } as never],
    };
    expect(sheetAttrs(extra).map((a) => a.label)).toEqual(['攻击', '']);
    expect(sheetPages(extra).map((p) => p.id)).toEqual(['p']);
    expect(sheetSkillViews(extra).map((v) => v.id)).toEqual(['type']);
    expect(sheetAttrs(null)).toEqual([]);
  });

  it('cycles martial arts -> enabled pages, skipping disabled ones', () => {
    const pages = [
      { id: 'passive', title: '被动', lines: [] },
      { id: 'zhoumu', title: '周目', lines: [], disabled: true, reason: '未满足条件' },
      { id: 'bond', title: '羁绊', lines: [] },
    ];
    expect(nextSheetPage(pages, null)).toBe('passive');
    expect(nextSheetPage(pages, 'passive')).toBe('bond');
    expect(nextSheetPage(pages, 'bond')).toBe(null);
    expect(nextSheetPage(pages, 'zhoumu')).toBe(null);
    expect(nextSheetPage(pages, 'bond', false)).toBe('passive');
    expect(nextSheetPage([], null)).toBe(null);
  });

  it('ui.getBattleInspectExtra is a core hook; inspectUnit is false without a battle host', async () => {
    expect(isKnownCoreHook('ui.getBattleInspectExtra')).toBe(true);
    const rt = await TsModRuntime.create(
      modWithEntry(`
      import { defineMod } from 'jyx3';
      export default defineMod((sdk) => {
        sdk.hook('ui.getBattleInspectExtra', (ctx) => ({
          attrs: [{ label: '攻击', value: ctx.unit.role.attack, suffix: '+5' }],
          skillViews: [{ id: 'power', label: '威力', cells: { s1: '面 1400' } }],
          tabs: [{ id: 'passive', title: '被动', lines: ['无'] }],
        }));
      });
    `)
    );
    try {
      const out = rt.invokeHookSync(
        'ui.getBattleInspectExtra',
        { unit: { unitId: 'u1', role: { attack: 42 } } as never },
        () => null
      ) as { attrs: Array<{ value: number }>; skillViews: unknown[] } | null;
      expect(out?.attrs[0].value).toBe(42);
      expect(out?.skillViews).toHaveLength(1);
      expect(rt.getSdk().battle.inspectUnit('u1')).toBe(false);
    } finally {
      rt.dispose();
    }
  });
});
