import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import {
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import { ModPackageSchema } from '../schema/modSchema';
import { useEditorStore } from '../../store/editorStore';

describe('Scene Editor Multi-Select & Walkable Area Editing', () => {
  it('supports multi-select, additive toggle, group transform, batch nudge, batch duplicate, and batch delete/hide', () => {
    const base = createBlankMod();
    base.scenes[0].sceneGltfUrl = '/assets/jyx2-3d/scenes/jyx2/50_yanjiju.glb';
    useEditorStore.getState().loadModIntoEditor(base);

    // Place 2 props and 1 chest
    useEditorStore.getState().addPropAt('rock', { x: 1, y: 0, z: 1 }, undefined, '石块甲');
    useEditorStore.getState().addPropAt('pine', { x: 4, y: 0, z: 2 }, undefined, '松树乙');
    useEditorStore.getState().addChestToScene({ x: 6, y: 0, z: 3 }, { silver: 88 });

    const sc0 = useEditorStore.getState().mod.scenes[0];
    const p1 = { kind: 'prop' as const, id: sc0.props[0].id };
    const p2 = { kind: 'prop' as const, id: sc0.props[1].id };
    const ch = { kind: 'chest' as const, id: sc0.chests[0].id };
    const wallNode = { kind: 'sceneNode' as const, id: 'Level/Walls/Wall_01' };

    // Box-select multiple targets (deduplicates cleanly)
    useEditorStore.getState().setSelectedTargets([p1, p2, p1]);
    expect(useEditorStore.getState().selectedTargets).toHaveLength(2);
    expect(useEditorStore.getState().selectedTarget).toEqual(p2);

    // Shift+Click toggle add & remove
    useEditorStore.getState().toggleSelectedTarget(ch);
    expect(useEditorStore.getState().selectedTargets).toHaveLength(3);
    useEditorStore.getState().addSelectedTargets([wallNode, ch]);
    expect(useEditorStore.getState().selectedTargets).toHaveLength(4);
    useEditorStore.getState().toggleSelectedTarget(p2);
    expect(useEditorStore.getState().selectedTargets).toHaveLength(3);

    // Group transform drag -> 1 undo step
    const histBefore = useEditorStore.getState().history.length;
    useEditorStore.getState().beginTransformDrag();
    useEditorStore.getState().updateMultiEntityTransforms(
      [
        {
          target: p1,
          position: { x: 11, y: 0, z: 11 },
          rotation: { x: 0, y: 0.5, z: 0 },
          scale: { x: 1.5, y: 1.5, z: 1.5 },
        },
        {
          target: wallNode,
          position: { x: 2, y: 0, z: -3 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      ],
      false
    );
    useEditorStore.getState().endTransformDrag();
    expect(useEditorStore.getState().history.length).toBe(histBefore + 1);
    expect(useEditorStore.getState().mod.scenes[0].props[0].position.x).toBe(11);
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Level/Walls/Wall_01']?.position?.z).toBe(-3);

    // Undo restores both simultaneously
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().mod.scenes[0].props[0].position.x).toBe(1);
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Level/Walls/Wall_01']).toBeUndefined();
    useEditorStore.getState().redo();

    // Batch nudge with world-transformed sceneNode nextPosition
    useEditorStore.getState().nudgeSelectedEntities(
      { x: 2, y: 0, z: -1 },
      {
        'Level/Walls/Wall_01': {
          position: { x: 2, y: 0, z: -3 },
          nextPosition: { x: 2, y: 0, z: -5 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      }
    );
    expect(useEditorStore.getState().mod.scenes[0].props[0].position.x).toBe(13);
    expect(useEditorStore.getState().mod.scenes[0].chests[0].position.x).toBe(8);
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Level/Walls/Wall_01']?.position?.z).toBe(-5);

    // Batch duplicate creates new prop + chest + cloned sceneNode prop
    useEditorStore.getState().duplicateSelectedEntity({
      'Level/Walls/Wall_01': { x: 10, y: 0, z: 10 },
    });
    expect(useEditorStore.getState().mod.scenes[0].props).toHaveLength(4);
    expect(useEditorStore.getState().mod.scenes[0].chests).toHaveLength(2);
    expect(useEditorStore.getState().selectedTargets).toHaveLength(3);

    // Batch delete/hide removes props/chests and sets sceneNode visible=false while protecting spawn
    useEditorStore.getState().setSelectedTargets([
      p1,
      wallNode,
      { kind: 'spawn', id: 'spawnPoint' },
    ]);
    useEditorStore.getState().deleteSelectedEntity();
    expect(useEditorStore.getState().mod.scenes[0].props.some((p) => p.id === p1.id)).toBe(false);
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Level/Walls/Wall_01']?.visible).toBe(false);
    expect(useEditorStore.getState().selectedTargets).toHaveLength(0);
  });

  it('paints, erases, clears, toggles auto-obstacles, and round-trips walkableArea in project files', () => {
    const base = createBlankMod();
    useEditorStore.getState().loadModIntoEditor(base);

    // Enabling walkable paint auto-shows overlays & disables competing tools
    useEditorStore.getState().setPlacementTool({ kind: 'chest', silver: 10 });
    useEditorStore.getState().setWalkablePaintTool('walkable');
    expect(useEditorStore.getState().placementTool).toBeNull();
    expect(useEditorStore.getState().showWalkableOverlay).toBe(true);
    expect(useEditorStore.getState().showColliders).toBe(true);

    useEditorStore.getState().setWalkableBrushRadius(1.2);
    useEditorStore.getState().paintWalkableAt({ x: 3.5, y: 0, z: 4.5 });
    const paintedWalkable = useEditorStore.getState().mod.scenes[0].walkableArea;
    expect(paintedWalkable).toBeDefined();
    expect(paintedWalkable!.cells['3,4']).toBe('walkable');

    // Paint blocked over (3,4)
    useEditorStore.getState().setWalkablePaintTool('blocked');
    useEditorStore.getState().paintWalkableAt({ x: 3.5, y: 0, z: 4.5 });
    expect(useEditorStore.getState().mod.scenes[0].walkableArea?.cells['3,4']).toBe('blocked');

    // Erase (3,4)
    useEditorStore.getState().setWalkablePaintTool('erase');
    useEditorStore.getState().paintWalkableAt({ x: 3.5, y: 0, z: 4.5 }, 'erase', 0.5);
    expect(useEditorStore.getState().mod.scenes[0].walkableArea?.cells['3,4']).toBeUndefined();

    // Paint again and toggle autoUpdateFromObstacles
    useEditorStore.getState().paintWalkableAt({ x: 8.5, y: 0, z: -2.5 }, 'walkable', 1.0);
    useEditorStore.getState().setWalkableAutoObstacles(false);
    expect(useEditorStore.getState().mod.scenes[0].walkableArea?.autoUpdateFromObstacles).toBe(false);

    // Schema validation + project file round-trip
    const modSnap = useEditorStore.getState().mod;
    expect(() => ModPackageSchema.parse(modSnap)).not.toThrow();
    const files = serializeModToProjectFiles(modSnap);
    const reassembled = deserializeProjectFilesToMod(files);
    expect(reassembled.ok).toBe(true);
    if (reassembled.ok) {
      expect(reassembled.mod.scenes[0].walkableArea?.autoUpdateFromObstacles).toBe(false);
      expect(reassembled.mod.scenes[0].walkableArea?.cells['8,-3']).toBe('walkable');
    }

    // Clear manual walkable edits
    useEditorStore.getState().clearWalkableEdits();
    expect(Object.keys(useEditorStore.getState().mod.scenes[0].walkableArea?.cells ?? {})).toHaveLength(0);
  });
});
