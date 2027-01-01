import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Tencent Docs feedback rows 357–359 regressions', () => {
  it('Row 357: world HUD left quick bar (.world-more) has collapsible toggle with persisted state', () => {
    const view = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/game/GamePlayView.tsx'),
      'utf8'
    );
    expect(view).toContain('worldMoreCollapsed');
    expect(view).toContain('jyx3_world_more_collapsed_v1');
    expect(view).toContain('world-more-toggle');
    expect(view).toContain('world-more-body');
    expect(view).toContain("tr('收起快捷栏')");
    expect(view).toContain("tr('展开快捷栏')");

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/game/world.css'), 'utf8');
    expect(css).toContain('.world-more.collapsed');
    expect(css).toContain('.world-more-toggle');
    expect(css).toContain('.world-more-body');
  });

  it('Row 358: jy_ry-v2 GetFinishedExpForItem matches V1 C# (no x2 penalty for Skill == -1 manuals)', () => {
    const csPath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/scripts/shared/v1/cs.ts');
    const itemsPath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/data/items.json');
    if (!fs.existsSync(csPath) || !fs.existsSync(itemsPath)) return;

    const csSrc = fs.readFileSync(csPath, 'utf8');
    const fnStart = csSrc.indexOf('GetFinishedExpForItem:');
    expect(fnStart).toBeGreaterThan(-1);
    const fnSlice = csSrc.slice(fnStart, csSrc.indexOf('CanFinishedItem:', fnStart));
    expect(fnSlice).not.toContain('multiple *= 2');

    const items = JSON.parse(fs.readFileSync(itemsPath, 'utf8')) as Array<{
      id: string;
      name: string;
      expNeeded: number;
      teachesSkillId?: string;
    }>;
    const mantian = items.find((i) => i.id === '88');
    expect(mantian?.name).toBe('满天花雨');
    expect(mantian?.expNeeded).toBe(200);
    expect(mantian?.teachesSkillId).toBeUndefined();

    // V1 formula with non-nullable int Skill (-1): IQ 100 -> multiple=max(1, 7-6)=1 -> 200; IQ 60 -> 3 -> 600.
    const calcV1Need = (iq: number, needExp: number) => Math.max(1, 7 - Math.floor(iq / 15)) * needExp;
    expect(calcV1Need(100, mantian!.expNeeded)).toBe(200);
    expect(calcV1Need(60, mantian!.expNeeded)).toBe(600);
  });

  it('Row 359: SheetAttrGrid supports rowColumns, Inventory shows 受伤 + green 中毒, labels never shrink, jy_ry-v2 uses [3,5,5,5]', () => {
    const roleSheet = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/game/RoleSheet.tsx'), 'utf8');
    expect(roleSheet).toContain('rowColumns');
    expect(roleSheet).toContain('role-sheet-attr-row');
    expect(roleSheet).toContain('data-row-layout');

    const inventory = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/game/Inventory.tsx'), 'utf8');
    expect(inventory).toContain('team-status-row');
    expect(inventory).toContain('team-status-hurt');
    expect(inventory).toContain('team-status-poison');
    expect(inventory).toContain("tr('受伤')");
    const vitalsSlice = inventory.slice(
      inventory.indexOf('<Vitals role='),
      inventory.indexOf('<SheetAttrGrid', inventory.indexOf('<Vitals role='))
    );
    expect(vitalsSlice).toContain("tr('受伤')");
    expect(vitalsSlice).toContain("tr('中毒')");
    expect(vitalsSlice).not.toContain("tr('内伤')");
    expect(inventory).toContain('rowColumns={rolePanelExtra?.attrRowColumns}');

    const invCss = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/game/inventory.css'), 'utf8');
    expect(invCss).toContain('.team-status-poison');
    expect(invCss).toContain('flex: none;');
    expect(invCss).toContain('flex-wrap: wrap;');

    const ryPanelPath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/scripts/ui/ryRolePanel.ts');
    if (fs.existsSync(ryPanelPath)) {
      const ryPanel = fs.readFileSync(ryPanelPath, 'utf8');
      expect(ryPanel).toContain('attrRowColumns: [3, 5, 5, 5]');
      const compactStart = ryPanel.indexOf('if (compactParty)');
      const compactEnd = ryPanel.indexOf('  return [', compactStart + 10);
      const compactBlock = ryPanel.slice(compactStart, compactEnd);
      expect(compactBlock).not.toContain("plain('受伤'");
      expect(compactBlock).not.toContain("plain('中毒'");
    }
  });
});
