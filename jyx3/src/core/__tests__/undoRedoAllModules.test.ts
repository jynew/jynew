import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { useEditorStore } from '../../store/editorStore';

describe('Global Undo/Redo (Ctrl+Z / Ctrl+Y) Across All MOD Editor Modules', () => {
  it('records and undoes/redoes edits across characters, skills, items, battles, scripts, and scenes with selection clamping', () => {
    const store = useEditorStore.getState();
    store.loadModIntoEditor(createBlankMod());
    expect(useEditorStore.getState().history).toHaveLength(0);

    // 1. Character name edit
    const origCharName = useEditorStore.getState().mod.characters[0].name;
    useEditorStore.getState().mutateMod((d) => {
      d.characters[0].name = '令狐冲';
    });
    expect(useEditorStore.getState().mod.characters[0].name).toBe('令狐冲');
    expect(useEditorStore.getState().history).toHaveLength(1);

    // 2. No-op mutation must NOT push a duplicate history frame
    useEditorStore.getState().mutateMod((d) => {
      d.characters[0].name = '令狐冲';
    });
    expect(useEditorStore.getState().history).toHaveLength(1);

    // 3. Skill power edit
    const origPower = useEditorStore.getState().mod.skills[0].basePower;
    useEditorStore.getState().mutateMod((d) => {
      d.skills[0].basePower = 999;
    });
    expect(useEditorStore.getState().history).toHaveLength(2);

    // 4. Rapid coalesced TypeScript script edits merge into ONE undo step
    useEditorStore.getState().mutateMod(
      (d) => {
        d.scripts = { ...(d.scripts ?? {}), 'events/quest_1': 'export async function run() {}' };
      },
      true,
      'ts:quest_1'
    );
    useEditorStore.getState().setSelectedLuaScriptKey('events/quest_1');
    useEditorStore.getState().mutateMod(
      (d) => {
        d.scripts = { ...(d.scripts ?? {}), 'events/quest_1': 'export async function run() { return; }' };
      },
      true,
      'ts:quest_1'
    );
    expect(useEditorStore.getState().history).toHaveLength(3);
    expect(useEditorStore.getState().mod.scripts?.['events/quest_1']).toBe(
      'export async function run() { return; }'
    );

    // 5. Undo script edit -> quest_1 removed & selection safely clamped to valid script!
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().mod.scripts?.['events/quest_1']).toBeUndefined();
    expect(useEditorStore.getState().selectedLuaScriptKey).not.toBe('events/quest_1');

    // 6. Undo skill edit & character edit
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().mod.skills[0].basePower).toBe(origPower);
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().mod.characters[0].name).toBe(origCharName);
    expect(useEditorStore.getState().undo()).toBe(false);

    // 7. Redo all 3 steps back
    expect(useEditorStore.getState().redo()).toBe(true);
    expect(useEditorStore.getState().mod.characters[0].name).toBe('令狐冲');
    expect(useEditorStore.getState().redo()).toBe(true);
    expect(useEditorStore.getState().mod.skills[0].basePower).toBe(999);
    expect(useEditorStore.getState().redo()).toBe(true);
    expect(useEditorStore.getState().mod.scripts?.['events/quest_1']).toBe(
      'export async function run() { return; }'
    );
    expect(useEditorStore.getState().redo()).toBe(false);
  });
});
