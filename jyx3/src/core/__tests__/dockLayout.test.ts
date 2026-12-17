import { describe, expect, it } from 'vitest';
import {
  collectDockPanelIds,
  computeDropZoneFromPoint,
  createSplitNode,
  createTabsNode,
  dockPanelToGroup,
  equalizeDockDivider,
  findTabsGroupContainingPanel,
  focusDockPanel,
  resizeDockSplit,
  sanitizeDockTree,
  setActiveDockTab,
  type DockNode,
} from '../editor/dockLayout';
import { SCENE_LAYOUT_PRESETS, SCENE_PANEL_IDS } from '../editor/sceneLayouts';

function makeDefault3Col(): DockNode {
  return createSplitNode(
    'root',
    'horizontal',
    [
      createTabsNode('g_left', ['palette'], 'palette'),
      createTabsNode('g_center', ['viewport'], 'viewport'),
      createTabsNode('g_right', ['inspector'], 'inspector'),
    ],
    [0.2, 0.6, 0.2]
  );
}

describe('Dockable & Resizable MOD Editor Layout Engine', () => {
  it('resizes split dividers within safe min bounds and preserves unit sum', () => {
    const base = makeDefault3Col();
    const grown = resizeDockSplit(base, 'root', 0, 0.15, 0.1);
    expect(grown.type).toBe('split');
    if (grown.type === 'split') {
      expect(grown.sizes[0]).toBeCloseTo(0.35, 3);
      expect(grown.sizes[1]).toBeCloseTo(0.45, 3);
      expect(grown.sizes[2]).toBeCloseTo(0.2, 3);
      const sum = grown.sizes.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 4);
    }

    // Extreme negative delta clamps to minFraction without collapsing to 0
    const clamped = resizeDockSplit(base, 'root', 0, -0.5, 0.1);
    if (clamped.type === 'split') {
      expect(clamped.sizes[0]).toBeGreaterThanOrEqual(0.099);
      expect(clamped.sizes[1]).toBeCloseTo(0.7, 2);
    }

    // Double-click equalizes adjacent pair
    const eq = equalizeDockDivider(base, 'root', 0);
    if (eq.type === 'split') {
      expect(eq.sizes[0]).toBeCloseTo(0.4, 3);
      expect(eq.sizes[1]).toBeCloseTo(0.4, 3);
    }
  });

  it('docks panels onto bottom/top/left/right and merges as tabs on center', () => {
    const base = makeDefault3Col();

    // 1. Dock inspector to bottom of g_left -> root becomes 2 horizontal panes, left is vertical split!
    const vertLeft = dockPanelToGroup(base, 'inspector', 'g_left', 'bottom');
    expect(collectDockPanelIds(vertLeft).sort()).toEqual(['inspector', 'palette', 'viewport']);
    expect(vertLeft.type).toBe('split');
    if (vertLeft.type === 'split') {
      expect(vertLeft.direction).toBe('horizontal');
      expect(vertLeft.children).toHaveLength(2);
      expect(vertLeft.children[0].type).toBe('split');
      if (vertLeft.children[0].type === 'split') {
        expect(vertLeft.children[0].direction).toBe('vertical');
        expect(collectDockPanelIds(vertLeft.children[0])).toEqual(['palette', 'inspector']);
      }
    }

    // 2. Stack inspector into g_left as a tab (center drop)
    const stacked = dockPanelToGroup(base, 'inspector', 'g_left', 'center');
    const grp = findTabsGroupContainingPanel(stacked, 'inspector');
    expect(grp).not.toBeNull();
    expect(grp?.panelIds).toEqual(['palette', 'inspector']);
    expect(grp?.activePanelId).toBe('inspector');

    // Switch active tab back to palette
    const switched = setActiveDockTab(stacked, grp!.id, 'palette');
    const grpAfter = findTabsGroupContainingPanel(switched, 'palette');
    expect(grpAfter?.activePanelId).toBe('palette');

    // 3. Undock inspector out of stacked tab group back to right of viewport
    const restored = dockPanelToGroup(switched, 'inspector', 'g_center', 'right');
    expect(restored.type).toBe('split');
    if (restored.type === 'split') {
      expect(restored.direction).toBe('horizontal');
      // Same-direction nested splits flatten cleanly back into 3 siblings
      expect(restored.children).toHaveLength(3);
      expect(collectDockPanelIds(restored)).toEqual(['palette', 'viewport', 'inspector']);
    }
  });

  it('sanitizes corrupted, stale, or missing panels in stored layouts safely', () => {
    const fallback = makeDefault3Col();
    const expected = ['palette', 'viewport', 'inspector'];

    // Corrupted primitive falls back cleanly
    expect(sanitizeDockTree('bad', expected, fallback)).toEqual(fallback);

    // Stored layout missing 'inspector' and containing an obsolete panel 'legacy' self-heals
    const stale = createSplitNode(
      'root',
      'horizontal',
      [
        createTabsNode('g1', ['palette', 'legacy'], 'legacy'),
        createTabsNode('g2', ['viewport'], 'viewport'),
      ],
      [0.3, 0.7]
    );
    const healed = sanitizeDockTree(stale, expected, fallback);
    expect(collectDockPanelIds(healed).sort()).toEqual(expected.sort());
    expect(collectDockPanelIds(healed)).not.toContain('legacy');
  });

  it('classifies drop zones accurately for edges vs center', () => {
    expect(computeDropZoneFromPoint(10, 100, 400, 300)).toBe('left');
    expect(computeDropZoneFromPoint(390, 100, 400, 300)).toBe('right');
    expect(computeDropZoneFromPoint(200, 15, 400, 300)).toBe('top');
    expect(computeDropZoneFromPoint(200, 285, 400, 300)).toBe('bottom');
    expect(computeDropZoneFromPoint(200, 150, 400, 300)).toBe('center');
  });

  it('builds valid Unity Scene Editor layout presets and focuses panels across tab groups', () => {
    for (const preset of SCENE_LAYOUT_PRESETS) {
      const tree = preset.build();
      expect(collectDockPanelIds(tree).sort()).toEqual([...SCENE_PANEL_IDS].sort());
    }

    // Default development layout has Assets and Console side-by-side (separate groups)
    const unityDefault = SCENE_LAYOUT_PRESETS[0].build();
    const assetsGrp = findTabsGroupContainingPanel(unityDefault, 'assets');
    const consoleGrp = findTabsGroupContainingPanel(unityDefault, 'console');
    expect(assetsGrp?.id).not.toBe(consoleGrp?.id);

    // Tabbed layout has Assets and Console in same group, focusing Console switches active tab
    const unityTabbed = SCENE_LAYOUT_PRESETS.find((p) => p.id === 'unity_tabbed')!.build();
    const consoleGrpBefore = findTabsGroupContainingPanel(unityTabbed, 'console');
    expect(consoleGrpBefore?.activePanelId).toBe('assets');

    const focused = focusDockPanel(unityTabbed, 'console');
    const consoleGrpAfter = findTabsGroupContainingPanel(focused, 'console');
    expect(consoleGrpAfter?.activePanelId).toBe('console');
  });
});
