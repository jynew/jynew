import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { useEditorStore } from '../../store/editorStore';

describe('EditorStore Level Editing & Undo/Redo Batching', () => {
  it('places all entity types (prop, npc, chest, portal, trigger, spawn), duplicates, and deletes safely', () => {
    const store = useEditorStore.getState();
    store.loadProjectIntoEditor(createBlankMod(), {
      backend: 'browser-idb',
      modId: 'custom-blank-mod',
      format: 'storage',
    });

    // 1. Place Prop
    useEditorStore.getState().setPlacementTool({ kind: 'prop', propKind: 'pavilion' });
    useEditorStore.getState().placeEntityAt({ x: 3, y: 0, z: -4 });
    expect(useEditorStore.getState().mod.scenes[0].props).toHaveLength(1);
    expect(useEditorStore.getState().placementTool).toBeNull(); // single-shot cleared

    // 2. Continuous placement for chests
    useEditorStore.getState().setContinuousPlace(true);
    useEditorStore.getState().setPlacementTool({ kind: 'chest', silver: 300 });
    useEditorStore.getState().placeEntityAt({ x: 1, y: 0, z: 1 });
    useEditorStore.getState().placeEntityAt({ x: 5, y: 0, z: 2 });
    expect(useEditorStore.getState().mod.scenes[0].chests).toHaveLength(2);
    expect(useEditorStore.getState().mod.scenes[0].chests[0].silver).toBe(300);
    expect(useEditorStore.getState().placementTool?.kind).toBe('chest');

    // 3. Place NPC, Portal, Trigger, Spawn
    useEditorStore.getState().setContinuousPlace(false);
    useEditorStore.getState().setPlacementTool({ kind: 'npc', characterId: 'bandit_1' });
    useEditorStore.getState().placeEntityAt({ x: -2, y: 0, z: 2 });
    const placedNpc = useEditorStore.getState().mod.scenes[0].npcs[0];
    expect(placedNpc.characterId).toBe('bandit_1');

    // Create quick dialogue event for NPC
    const createdEvId = useEditorStore.getState().createQuickDialogueEventForNpc(placedNpc.id);
    expect(createdEvId).toBeTruthy();
    expect(useEditorStore.getState().mod.scenes[0].npcs[0].eventId).toBe(createdEvId);

    // Duplicate NPC
    useEditorStore.getState().setSelectedTarget({ kind: 'npc', id: placedNpc.id });
    useEditorStore.getState().duplicateSelectedEntity();
    expect(useEditorStore.getState().mod.scenes[0].npcs).toHaveLength(2);

    // Portal & Trigger
    useEditorStore.getState().setPlacementTool({ kind: 'portal', targetSceneId: 'scene_start' });
    useEditorStore.getState().placeEntityAt({ x: 0, y: 0, z: 12 });
    expect(useEditorStore.getState().mod.scenes[0].portals).toHaveLength(1);

    useEditorStore.getState().setPlacementTool({ kind: 'trigger', eventId: '' });
    useEditorStore.getState().placeEntityAt({ x: 2, y: 0, z: 4 });
    expect(useEditorStore.getState().mod.scenes[0].triggers).toHaveLength(1);

    // SpawnPoint move + cannot delete spawn
    useEditorStore.getState().setPlacementTool({ kind: 'spawn' });
    useEditorStore.getState().placeEntityAt({ x: 7, y: 0, z: 9 });
    expect(useEditorStore.getState().mod.scenes[0].spawnPoint.x).toBe(7);
    expect(useEditorStore.getState().selectedTarget?.kind).toBe('spawn');
    useEditorStore.getState().deleteSelectedEntity();
    expect(useEditorStore.getState().selectedTarget?.kind).toBe('spawn');
  });

  it('batches gizmo transform drags into a single undo/redo step and guards scene deletion', () => {
    const store = useEditorStore.getState();
    store.loadModIntoEditor(createBlankMod());
    useEditorStore.getState().addChestToScene({ x: 0, y: 0, z: 0 });
    const chestId = useEditorStore.getState().mod.scenes[0].chests[0].id;
    const historyLenBeforeDrag = useEditorStore.getState().history.length;

    useEditorStore.getState().beginTransformDrag();
    useEditorStore.getState().updateEntityTransform(
      { kind: 'chest', id: chestId },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 1, z: 1 },
      false
    );
    useEditorStore.getState().updateEntityTransform(
      { kind: 'chest', id: chestId },
      { x: 5, y: 0, z: 3 },
      { x: 0, y: 0.5, z: 0 },
      { x: 1, y: 1, z: 1 },
      false
    );
    useEditorStore.getState().endTransformDrag();

    expect(useEditorStore.getState().history.length).toBe(historyLenBeforeDrag + 1);
    expect(useEditorStore.getState().mod.scenes[0].chests[0].position.x).toBe(5);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().mod.scenes[0].chests[0].position.x).toBe(0);

    useEditorStore.getState().redo();
    expect(useEditorStore.getState().mod.scenes[0].chests[0].position.x).toBe(5);

    // Scene duplication & protected deletion
    const firstId = useEditorStore.getState().mod.scenes[0].id;
    useEditorStore.getState().deleteScene(firstId);
    expect(useEditorStore.getState().mod.scenes).toHaveLength(1); // cannot delete last scene

    useEditorStore.getState().duplicateScene(firstId);
    expect(useEditorStore.getState().mod.scenes).toHaveLength(2);
    const secondId = useEditorStore.getState().mod.scenes[1].id;
    useEditorStore.getState().deleteScene(secondId);
    expect(useEditorStore.getState().mod.scenes).toHaveLength(1);
  });
});
