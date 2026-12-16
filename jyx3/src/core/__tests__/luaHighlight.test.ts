import { describe, expect, it } from 'vitest';
import { sortLuaScriptKeys, tokenizeLua } from '../events/luaHighlight';
import { createBlankMod } from '../../data/blankMod';
import { useEditorStore } from '../../store/editorStore';

describe('Lua 5.4 Syntax Tokenizer & Script Editor Helpers', () => {
  it('tokenizes rich JYX2/JYX3 Lua 5.4 code losslessly with accurate token classes', () => {
    const sample = [
      '-- 单行注释：检查标记',
      '--[=[ 多行注释',
      '  包含 [[ 嵌套 ]] 与 Talk(0, "不应高亮为代码")',
      ']=]',
      'local hp = 0x1F + 3.14 - .5 + 1e-2',
      'if GetFlagInt("quest_1") == 0 and not InTeam(2) then',
      '  Talk(0, "少侠说：\\"请赐教！\\"", \'talkname0\', 1)',
      '  local desc = [[长文本',
      '多行内容]]',
      '  jyx2_ReplaceSceneObject("", "Level/Gate", "0")',
      '  scene_api.SetActive("Level/Gate", false)',
      '  local x = math.floor(tonumber("42"))',
      '  myHelper(desc .. tostring(x))',
      '  goto label0',
      'end',
      '::label0::',
      'do return end',
    ].join('\n');

    const tokens = tokenizeLua(sample);
    // Strict lossless guarantee
    expect(tokens.map((t) => t.text).join('')).toBe(sample);

    const byKind = (kind: string) => tokens.filter((t) => t.kind === kind).map((t) => t.text);

    expect(byKind('comment')).toEqual([
      '-- 单行注释：检查标记',
      '--[=[ 多行注释\n  包含 [[ 嵌套 ]] 与 Talk(0, "不应高亮为代码")\n]=]',
    ]);
    expect(byKind('keyword')).toEqual(
      expect.arrayContaining(['local', 'if', 'and', 'not', 'then', 'false', 'goto', 'end', 'do', 'return'])
    );
    expect(byKind('api')).toEqual(
      expect.arrayContaining(['GetFlagInt', 'InTeam', 'Talk', 'jyx2_ReplaceSceneObject', 'scene_api'])
    );
    expect(byKind('builtin')).toEqual(
      expect.arrayContaining(['math', 'tonumber', 'tostring'])
    );
    expect(byKind('function')).toEqual(
      expect.arrayContaining(['SetActive', 'floor', 'myHelper'])
    );
    expect(byKind('label')).toEqual(['::label0::']);
    expect(byKind('string')).toEqual([
      '"quest_1"',
      '"少侠说：\\"请赐教！\\""',
      "'talkname0'",
      '[[长文本\n多行内容]]',
      '""',
      '"Level/Gate"',
      '"0"',
      '"Level/Gate"',
      '"42"',
    ]);
    expect(byKind('number')).toEqual(['0x1F', '3.14', '.5', '1e-2', '0', '2', '0', '1']);
    expect(byKind('operator')).toEqual(expect.arrayContaining(['==', '..']));
  });

  it('handles edge cases (empty string, unclosed quotes/comments, CRLF, unicode) without hanging', () => {
    const cases = [
      '',
      'Talk(0, "未闭合字符串\nlocal a = 1',
      '--[[未闭合多行注释\nTalk(0, "x")',
      '[==[未闭合长字符串\r\n第二行',
      'a ~= b and c <= d // 2 .. ...',
      'local 江湖 = 100',
    ];
    for (const src of cases) {
      const tokens = tokenizeLua(src);
      expect(tokens.map((t) => t.text).join('')).toBe(src);
    }
    // Unclosed double-quoted string must terminate at newline so next line highlights cleanly
    const unclosed = tokenizeLua('Talk(0, "未闭合\nlocal x = 1');
    expect(unclosed.some((t) => t.kind === 'keyword' && t.text === 'local')).toBe(true);
  });

  it('sorts numeric script keys ascending first, then named keys naturally', () => {
    const sorted = sortLuaScriptKeys(['quest_10', '2', '100', 'quest_2', '1', 'welcome', '10']);
    expect(sorted).toEqual(['1', '2', '10', '100', 'quest_2', 'quest_10', 'welcome']);
  });

  it('createQuickLuaScriptForNpc creates a Lua script, binds lua:<key> to NPC, and selects it', () => {
    const blank = createBlankMod();
    useEditorStore.getState().loadModIntoEditor(blank);
    useEditorStore.getState().setPlacementTool({ kind: 'npc', characterId: 'bandit_1' });
    useEditorStore.getState().placeEntityAt({ x: 1, y: 0, z: 2 });
    const npc = useEditorStore.getState().mod.scenes[0].npcs[0];

    const ref = useEditorStore.getState().createQuickLuaScriptForNpc(npc.id);
    expect(ref).toBe('lua:npc_bandit_1');
    const state = useEditorStore.getState();
    expect(state.selectedLuaScriptKey).toBe('npc_bandit_1');
    expect(state.mod.scenes[0].npcs[0].eventId).toBe('lua:npc_bandit_1');
    expect(state.mod.luaScripts?.['npc_bandit_1']).toContain('Talk(0,');

    // Second call for another NPC with same characterId allocates unique suffix
    useEditorStore.getState().setPlacementTool({ kind: 'npc', characterId: 'bandit_1' });
    useEditorStore.getState().placeEntityAt({ x: 3, y: 0, z: 4 });
    const npc2 = useEditorStore.getState().mod.scenes[0].npcs[1];
    const ref2 = useEditorStore.getState().createQuickLuaScriptForNpc(npc2.id);
    expect(ref2).toBe('lua:npc_bandit_1_1');
    expect(useEditorStore.getState().selectedLuaScriptKey).toBe('npc_bandit_1_1');
  });
});
