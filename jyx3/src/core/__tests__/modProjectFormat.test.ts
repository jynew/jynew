import { describe, expect, it } from 'vitest';
import {
  deserializeProjectFilesToMod,
  sanitizeProjectFileStem,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import { validateMod } from '../mod/validateMod';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

describe('AI-Friendly Multi-File MOD Project Format', () => {
  it('roundtrips a complete ModPackage with luaScripts and clonedFrom marker losslessly', () => {
    const modWithLua: ModPackage = {
      ...structuredClone(TEST_MOD),
      luaScripts: {
        '101': 'Talk(0, "测试对话", "talkname0", 1);\ndo return end;',
        'custom:side_quest': 'AddItem(1, 2);\ndo return end;',
      },
    };
    const clonedFrom = {
      sourceId: 'remote-src',
      sourceName: '社区远程源',
      sourceKind: 'remote' as const,
      originalModId: 'orig-mod',
      originalName: '原始武侠',
      originalVersion: '1.2.0',
      clonedAt: '2026-12-16T00:00:00.000Z',
    };

    const files = serializeModToProjectFiles(modWithLua, { clonedFrom });
    expect(files['mod.manifest.json']).toBeDefined();
    expect(files['.jyx3-project.json']).toBeDefined();
    expect(files['AGENTS.md']).toContain(modWithLua.meta.name);
    expect(files['AGENTS.md']).toContain('qingyun_village');
    expect(files['AGENTS.md']).toContain('原始武侠');
    expect(files['ai/ai-context.json']).toBeDefined();
    expect(files['scenes/qingyun_village.scene.json']).toBeDefined();
    expect(files['data/characters.json']).toBeDefined();
    expect(files['data/skills.json']).toBeDefined();
    expect(files['data/items.json']).toBeDefined();
    expect(files['scripts/101.lua']).toContain('测试对话');

    const ctx = JSON.parse(files['ai/ai-context.json']) as {
      enums: { propKinds: string[]; eventNodeTypes: string[] };
      scenes: Array<{ id: string }>;
    };
    expect(ctx.enums.propKinds).toContain('pavilion');
    expect(ctx.enums.eventNodeTypes).toContain('startBattle');
    expect(ctx.scenes.map((s) => s.id)).toContain('qingyun_village');

    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.format).toBe('directory');
      expect(restored.marker?.clonedFrom?.originalModId).toBe('orig-mod');
      expect(restored.mod.meta).toEqual(modWithLua.meta);
      expect(restored.mod.scenes.length).toBe(modWithLua.scenes.length);
      expect(restored.mod.events.length).toBe(modWithLua.events.length);
      expect(restored.mod.luaScripts).toEqual(modWithLua.luaScripts);
      expect(validateMod(restored.mod).valid).toBe(true);
    }
  });

  it('auto-discovers AI-added scenes, events, and lua scripts without editing mod.manifest.json', () => {
    const files = serializeModToProjectFiles(structuredClone(TEST_MOD));

    files['scenes/ai_inn.scene.json'] = JSON.stringify({
      id: 'ai_inn',
      name: '龙门客栈',
      subtitle: 'AI 自动追加的场景',
      isWorldMap: false,
      theme: 'night_inn',
      groundSize: 48,
      bgmId: '0',
      ambientColor: '#a8c0d8',
      fogColor: '#1c2530',
      spawnPoint: { x: 0, y: 0, z: 6, rotY: 0 },
      props: [],
      npcs: [],
      chests: [],
      portals: [],
      triggers: [],
      battleGrid: {
        cols: 12,
        rows: 10,
        cellSize: 2.2,
        originX: -12,
        originZ: -10,
        cells: {},
      },
    });

    files['events/ev_ai_quest.event.json'] = JSON.stringify({
      id: 'ev_ai_quest',
      name: '客栈遇袭',
      description: 'AI 新增事件图',
      nodes: [
        {
          id: 'n_start',
          type: 'start',
          position: { x: 80, y: 120 },
          data: {},
          next: 'n_msg',
          outputs: {},
        },
        {
          id: 'n_msg',
          type: 'showMessage',
          position: { x: 300, y: 120 },
          data: { message: '风声鹤唳！' },
          outputs: {},
        },
      ],
    });

    files['scripts/9001.lua'] = 'Talk(0, "AI 脚本", "talkname0", 1);';

    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.mod.scenes.some((s) => s.id === 'ai_inn')).toBe(true);
      expect(restored.mod.events.some((e) => e.id === 'ev_ai_quest')).toBe(true);
      expect(restored.mod.luaScripts?.['9001']).toContain('AI 脚本');
    }
  });

  it('sanitizes unsafe filenames and Windows reserved names and resolves single-file fallback', () => {
    expect(sanitizeProjectFileStem('CON')).toBe('_CON');
    expect(sanitizeProjectFileStem('nul')).toBe('_nul');
    expect(sanitizeProjectFileStem('foo:bar/baz*qux?')).toBe('foo_bar_baz_qux');

    // Duplicate stem collision resolution when two scripts sanitize to same stem
    const modDup: ModPackage = {
      ...structuredClone(TEST_MOD),
      luaScripts: {
        'a/b': 'return 1',
        'a:b': 'return 2',
      },
    };
    const files = serializeModToProjectFiles(modDup);
    expect(files['scripts/a_b.lua']).toBe('return 1');
    expect(files['scripts/a_b_2.lua']).toBe('return 2');
    const back = deserializeProjectFilesToMod(files);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.mod.luaScripts).toEqual({ 'a/b': 'return 1', 'a:b': 'return 2' });
    }

    // Single-file fallback
    const single = deserializeProjectFilesToMod({
      'custom.jyx3mod.json': JSON.stringify(TEST_MOD),
    });
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(single.format).toBe('single-file');
      expect(single.mod.meta.id).toBe(TEST_MOD.meta.id);
    }
  });
});
