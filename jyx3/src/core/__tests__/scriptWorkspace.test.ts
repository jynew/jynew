import { describe, expect, it } from 'vitest';
import {
  buildScriptFolderTree,
  buildScriptSceneTree,
  closeAllScriptTabs,
  closeOtherScriptTabs,
  closeScriptTab,
  createInitialScriptWorkspace,
  openScriptInWorkspace,
  openScriptSplitRight,
  renameScriptInWorkspace,
  syncWorkspaceWithAvailableKeys,
} from '../editor/scriptWorkspace';
import {
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import { TEST_MOD } from './fixtures/testModFixture';

describe('VS Code Project Explorer Tree & Multi-Tab / Split-Pane Lua Workspace', () => {
  it('builds hierarchical folder tree with natural numeric file order and empty folders', () => {
    const tree = buildScriptFolderTree(
      ['10', '2', '0', 'quests/main_01', 'quests/chapter2/boss', 'npc/elder'],
      ['empty_dir/sub']
    );

    // Folders come first sorted alphabetically, then root files sorted numerically (0, 2, 10)
    const folderNames = tree.filter((n) => n.type === 'folder').map((n) => n.name);
    const rootFiles = tree.filter((n) => n.type === 'file').map((n) => n.name);
    expect(folderNames).toEqual(['empty_dir', 'npc', 'quests']);
    expect(rootFiles).toEqual(['0.ts', '2.ts', '10.ts']);

    const questsFolder = tree.find((n) => n.type === 'folder' && n.name === 'quests');
    expect(questsFolder?.type === 'folder' && questsFolder.count).toBe(2);
  });

  it('groups scripts by referencing 3D scenes plus an unreferenced folder', () => {
    const folders = buildScriptSceneTree(['0', '1', '2'], {
      '0': [{ sceneId: 'sc0', sceneName: '莫穿林居', label: 'NPC 交互' }],
      '1': [
        { sceneId: 'sc0', sceneName: '莫穿林居', label: '宝箱交互' },
        { sceneId: 'sc1', sceneName: '莫桥山庄', label: '触发器' },
      ],
    });
    expect(folders.map((f) => f.name)).toEqual([
      '莫穿林居',
      '莫桥山庄',
      '公共 / 未绑定场景脚本',
    ]);
    expect(folders[0].count).toBe(2);
    expect(folders[1].count).toBe(1);
    expect(folders[2].count).toBe(1);
  });

  it('supports opening multiple tabs, splitting side-by-side, renaming, and closing cleanly', () => {
    let ws = createInitialScriptWorkspace('0');
    ws = openScriptInWorkspace(ws, '1');
    ws = openScriptInWorkspace(ws, 'quests/intro');
    expect(ws.primaryTabs).toEqual(['0', '1', 'quests/intro']);
    expect(ws.primaryActive).toBe('quests/intro');

    // Open a file side-by-side in right split pane
    ws = openScriptSplitRight(ws, '2');
    expect(ws.secondaryTabs).toEqual(['2']);
    expect(ws.secondaryActive).toBe('2');
    expect(ws.focusedPane).toBe('secondary');

    // Opening another file while focused in secondary opens in secondary
    ws = openScriptInWorkspace(ws, '1');
    expect(ws.secondaryTabs).toEqual(['2', '1']);
    expect(ws.secondaryActive).toBe('1');

    // Renaming updates BOTH panes cleanly
    ws = renameScriptInWorkspace(ws, '1', 'npc/elder');
    expect(ws.primaryTabs).toContain('npc/elder');
    expect(ws.secondaryTabs).toContain('npc/elder');
    expect(ws.secondaryActive).toBe('npc/elder');

    // Close other tabs in primary
    ws = closeOtherScriptTabs(ws, 'primary', 'quests/intro');
    expect(ws.primaryTabs).toEqual(['quests/intro']);

    // Closing primary's last tab promotes secondary to primary cleanly
    ws = closeScriptTab(ws, 'primary', 'quests/intro');
    expect(ws.primaryTabs).toEqual(['2', 'npc/elder']);
    expect(ws.secondaryTabs).toEqual([]);
    expect(ws.focusedPane).toBe('primary');

    // Syncing with deleted script prunes it safely
    ws = syncWorkspaceWithAvailableKeys(ws, ['2', '0'], '0');
    expect(ws.primaryTabs).toEqual(['2']);
    expect(ws.primaryActive).toBe('2');

    // Close all tabs
    ws = closeAllScriptTabs(ws);
    expect(ws.primaryTabs).toEqual([]);
    expect(ws.primaryActive).toBeNull();
    expect(ws.secondaryTabs).toEqual([]);
    expect(ws.secondaryActive).toBeNull();

    // Syncing with null fallback preserves user's Close All empty state
    ws = syncWorkspaceWithAvailableKeys(ws, ['2', '0'], null);
    expect(ws.primaryTabs).toEqual([]);
    expect(ws.primaryActive).toBeNull();
  });

  it('roundtrips subdirectory TypeScript script paths cleanly in multi-file MOD projects', () => {
    const mod = structuredClone(TEST_MOD);
    mod.scripts = {
      '0': "import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.talk(0, '根脚本', 'talkname0', 1); }\n",
      'quests/chapter1/intro':
        "import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.talk(0, '子目录脚本', 'talkname0', 1); }\n",
    };
    const files = serializeModToProjectFiles(mod);
    expect(files['scripts/0.ts']).toBeDefined();

    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.mod.scripts?.['quests/chapter1/intro']).toContain('子目录脚本');
      expect(restored.mod.scripts?.['0']).toContain('根脚本');
    }
  });
});
