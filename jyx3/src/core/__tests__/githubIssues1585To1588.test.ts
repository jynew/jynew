import { describe, expect, it, vi } from 'vitest';
import {
  exportBuiltinTableToCsv,
  parseBuiltinTableCsvImport,
} from '../editor/configTableCsv';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import { CharacterDefSchema } from '../schema/modSchema';
import { createBlankMod } from '../../data/blankMod';
import {
  makeWaypointEntityId,
  parseWaypointEntityId,
} from '../../engine/core/types';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';

describe('GitHub #1587 — Character defaultDialogue (one-line NPC talk without script)', () => {
  it('validates, serializes multi-file project, and round-trips CSV cleanly', () => {
    const parsed = CharacterDefSchema.parse({
      id: 'npc_guard',
      name: '守卫',
      sex: 'male',
      bio: '城门口的值班守卫。',
      defaultDialogue: '站住！入城请出示腰牌。',
    });
    expect(parsed.defaultDialogue).toBe('站住！入城请出示腰牌。');
    expect(parsed.bio).toBe('城门口的值班守卫。');

    const mod = createBlankMod();
    mod.characters[0].bio = '人物小传不影响对话。';
    mod.characters[0].defaultDialogue = '今日天气不错，少侠慢走！';

    const files = serializeModToProjectFiles(mod);
    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok ? '' : restored.error).toBe('');
    if (restored.ok) {
      expect(restored.mod.characters[0].defaultDialogue).toBe('今日天气不错，少侠慢走！');
      expect(restored.mod.characters[0].bio).toBe('人物小传不影响对话。');
    }

    const csv = exportBuiltinTableToCsv('characters', mod);
    expect(csv).toContain('默认交互台词');
    expect(csv).toContain('今日天气不错，少侠慢走！');
    const preview = parseBuiltinTableCsvImport('characters', csv, mod);
    expect(preview.errors).toEqual([]);
    expect((preview.validRows[0] as { defaultDialogue?: string }).defaultDialogue).toBe(
      '今日天气不错，少侠慢走！'
    );
  });

  it('prefers bound event, otherwise speaks defaultDialogue, else falls back to bio/greeting', async () => {
    const mod = createBlankMod();
    const char = mod.characters[0];
    char.bio = '这是简介文本';
    char.defaultDialogue = '这是单句台词';
    const scene = mod.scenes[0];
    scene.npcs = [
      {
        id: 'npc_line',
        characterId: char.id,
        position: { x: 0, y: 0, z: 0 },
        rotY: 0,
        interactRadius: 2.5,
        hiddenByDefault: false,
      },
      {
        id: 'npc_bound',
        characterId: char.id,
        position: { x: 2, y: 0, z: 0 },
        rotY: 0,
        interactRadius: 2.5,
        eventId: 'ev_custom',
        hiddenByDefault: false,
      },
    ];

    const runEventSpy = vi.fn(async () => {});
    useGameStore.setState({
      activeMod: mod,
      runEventById: runEventSpy as never,
      isEventRunning: false,
      battle: null,
      runtime: {
        version: '1.0.0',
        slotId: 't_1587',
        savedAt: new Date().toISOString(),
        sceneId: scene.id,
        playerPos: { x: 0, y: 0, z: 0 },
        playerRotY: 0,
        party: [],
        inventory: [],
        silver: 0,
        flags: {},
        vars: {},
        openedChests: [],
        sceneObjectStates: {},
        eventOverrides: {},
        playTimeSec: 0,
      } as never,
      dialogue: null,
    });

    // 1. Unbound NPC speaks defaultDialogue (not bio)
    const p1 = useGameStore.getState().interactWithTarget({ kind: 'npc', id: 'npc_line' });
    await Promise.resolve();
    const dlg1 = useGameStore.getState().dialogue;
    expect(dlg1?.kind).toBe('talk');
    if (dlg1?.kind === 'talk') {
      expect(dlg1.text).toBe('这是单句台词');
      dlg1.resolve();
    }
    await p1;

    // 2. Empty defaultDialogue falls back to bio
    char.defaultDialogue = '   ';
    const p2 = useGameStore.getState().interactWithTarget({ kind: 'npc', id: 'npc_line' });
    await Promise.resolve();
    const dlg2 = useGameStore.getState().dialogue;
    expect(dlg2?.kind).toBe('talk');
    if (dlg2?.kind === 'talk') {
      expect(dlg2.text).toBe('这是简介文本');
      dlg2.resolve();
    }
    await p2;

    // 3. Bound NPC still runs its event script instead of defaultDialogue
    char.defaultDialogue = '不会被说出';
    await useGameStore.getState().interactWithTarget({ kind: 'npc', id: 'npc_bound' });
    expect(runEventSpy).toHaveBeenCalledWith('ev_custom', expect.objectContaining({ entityKey: 'npc_bound' }));
  });
});

describe('GitHub #1586 — EditorStore first-class waypoint placement, transform, duplicate & delete', () => {
  it('supports placing, translating without locking auto-facing, rotating rotY, duplicating, deleting, and undo/redo', () => {
    expect(parseWaypointEntityId(makeWaypointEntityId('npc:1', 2))).toEqual({
      npcId: 'npc:1',
      index: 2,
    });
    expect(parseWaypointEntityId('plain_id')).toBeNull();

    const mod = createBlankMod();
    const scene = mod.scenes[0];
    scene.npcs = [
      {
        id: 'npc_patrol',
        characterId: mod.characters[0].id,
        position: { x: 0, y: 0, z: 0 },
        rotY: 0,
        interactRadius: 2.5,
        hiddenByDefault: false,
      },
    ];

    useEditorStore.getState().loadModIntoEditor(mod);
    useEditorStore.getState().setSelectedSceneId(scene.id);
    useEditorStore.getState().setContinuousPlace(false);
    useEditorStore.getState().setPlacementTool({ kind: 'waypoint', npcId: 'npc_patrol' });
    useEditorStore.getState().placeEntityAt({ x: 4, y: 0, z: 0 }, 0);

    let npc = useEditorStore.getState().mod.scenes[0].npcs[0];
    expect(npc.behavior?.enabled).toBe(true);
    expect(npc.behavior?.waypoints).toHaveLength(1);
    expect(npc.behavior?.waypoints[0].rotY).toBeUndefined();
    const wpId0 = makeWaypointEntityId('npc_patrol', 0);
    expect(useEditorStore.getState().selectedTarget).toEqual({ kind: 'waypoint', id: wpId0 });

    // Pure translate keeps `rotY` undefined (auto-facing travel direction).
    useEditorStore.getState().setGizmoMode('translate');
    useEditorStore.getState().updateMultiEntityTransforms([
      {
        target: { kind: 'waypoint', id: wpId0 },
        position: { x: 6, y: 0, z: 0 },
        rotation: { x: 0, y: Math.PI / 2, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      },
    ]);
    npc = useEditorStore.getState().mod.scenes[0].npcs[0];
    expect(npc.behavior?.waypoints[0].position.x).toBe(6);
    expect(npc.behavior?.waypoints[0].rotY).toBeUndefined();

    // Rotate tool writes explicit `rotY`.
    useEditorStore.getState().setGizmoMode('rotate');
    useEditorStore.getState().updateMultiEntityTransforms([
      {
        target: { kind: 'waypoint', id: wpId0 },
        position: { x: 6, y: 0, z: 0 },
        rotation: { x: 0, y: 1.5708, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      },
    ]);
    npc = useEditorStore.getState().mod.scenes[0].npcs[0];
    expect(npc.behavior?.waypoints[0].rotY).toBeCloseTo(1.5708, 3);

    // Duplicate inserts next waypoint and selects it.
    useEditorStore.getState().duplicateSelectedEntity();
    expect(useEditorStore.getState().mod.scenes[0].npcs[0].behavior?.waypoints).toHaveLength(2);
    expect(useEditorStore.getState().selectedTarget).toEqual({
      kind: 'waypoint',
      id: makeWaypointEntityId('npc_patrol', 1),
    });

    // Delete both waypoints falls back to parent NPC.
    useEditorStore.getState().deleteSelectedEntity();
    expect(useEditorStore.getState().mod.scenes[0].npcs[0].behavior?.waypoints).toHaveLength(1);
    useEditorStore.getState().deleteSelectedEntity();
    expect(useEditorStore.getState().mod.scenes[0].npcs[0].behavior?.waypoints).toHaveLength(0);
    expect(useEditorStore.getState().selectedTarget).toEqual({ kind: 'npc', id: 'npc_patrol' });

    // Undo restores waypoint and keeps valid selection.
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().mod.scenes[0].npcs[0].behavior?.waypoints).toHaveLength(1);
  });
});
