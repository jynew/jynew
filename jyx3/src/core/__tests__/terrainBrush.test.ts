import { describe, expect, it } from 'vitest';
import {
  applyTerrainBrushStroke,
  createDefaultTerrainEdits,
  hasAnyTerrainEdits,
  packTerrainSplatBuffers,
  sampleTerrainHeightDelta,
} from '../editor/terrainBrush';
import { SceneDefSchema } from '../schema/modSchema';
import { useEditorStore } from '../../store/editorStore';
import { createBlankMod } from '../../data/blankMod';

describe('terrainBrush pure engine', () => {
  const bounds = { minX: -32, maxX: 32, minZ: -32, maxZ: 32 };

  it('sculpts hills and valleys with smooth cosine falloff and bilinear sampling', () => {
    const edits = createDefaultTerrainEdits(bounds, 64);
    expect(hasAnyTerrainEdits(edits)).toBe(false);

    const raiseRes = applyTerrainBrushStroke(edits, {
      mode: 'raise',
      worldX: 0,
      worldZ: 0,
      radius: 4,
      strength: 1.0,
    });
    expect(raiseRes.changed).toBe(true);
    expect(raiseRes.affectedCells).toBeGreaterThan(20);
    expect(hasAnyTerrainEdits(edits)).toBe(true);

    const centerH = sampleTerrainHeightDelta(edits, 0, 0);
    const midH = sampleTerrainHeightDelta(edits, 2, 0);
    const edgeH = sampleTerrainHeightDelta(edits, 6, 0);
    expect(centerH).toBeGreaterThan(0.3);
    expect(midH).toBeGreaterThan(0.05);
    expect(midH).toBeLessThan(centerH);
    expect(edgeH).toBe(0);

    // Lowering twice at center brings it below zero
    for (let i = 0; i < 3; i++) {
      applyTerrainBrushStroke(edits, {
        mode: 'lower',
        worldX: 0,
        worldZ: 0,
        radius: 4,
        strength: 1.0,
      });
    }
    expect(sampleTerrainHeightDelta(edits, 0, 0)).toBeLessThan(-0.3);
  });

  it('flattens and smooths sculpted terrain', () => {
    const edits = createDefaultTerrainEdits(bounds, 64);
    // Create sharp spike at center
    edits.heightDeltas['32,32'] = 6;
    applyTerrainBrushStroke(edits, {
      mode: 'smooth',
      worldX: 0,
      worldZ: 0,
      radius: 3,
      strength: 1.0,
    });
    expect(edits.heightDeltas['32,32']).toBeLessThan(6);
    expect(edits.heightDeltas['33,32'] ?? 0).toBeGreaterThan(0);

    // Flatten toward target 2.5
    for (let i = 0; i < 6; i++) {
      applyTerrainBrushStroke(edits, {
        mode: 'flatten',
        worldX: 0,
        worldZ: 0,
        radius: 3,
        strength: 1.0,
        flattenTargetDelta: 2.5,
      });
    }
    expect(sampleTerrainHeightDelta(edits, 0, 0)).toBeCloseTo(2.5, 1);
  });

  it('paints multiple surface layers, blends transitions, packs GPU splat buffers, and erases cleanly', () => {
    const edits = createDefaultTerrainEdits(bounds, 32);

    // Paint dirt on left and stone on right
    for (let i = 0; i < 3; i++) {
      applyTerrainBrushStroke(edits, {
        mode: 'paint',
        worldX: -4,
        worldZ: 0,
        radius: 4,
        strength: 0.9,
        layer: 'dirt',
      });
      applyTerrainBrushStroke(edits, {
        mode: 'paint',
        worldX: 4,
        worldZ: 0,
        radius: 4,
        strength: 0.9,
        layer: 'stone',
      });
    }

    const leftCell = edits.splatWeights['14,16'];
    const rightCell = edits.splatWeights['18,16'];
    expect(leftCell?.dirt ?? 0).toBeGreaterThan(0.5);
    expect(rightCell?.stone ?? 0).toBeGreaterThan(0.5);

    // Blend across the boundary (worldX=0 => gx=16, gz=16)
    applyTerrainBrushStroke(edits, {
      mode: 'blend',
      worldX: 0,
      worldZ: 0,
      radius: 5,
      strength: 0.9,
    });
    const packed = packTerrainSplatBuffers(edits);
    expect(packed.texSize).toBe(33);
    expect(packed.splat0.length).toBe(33 * 33 * 4);
    expect(packed.splat1.length).toBe(33 * 33 * 4);
    // Check dirt channel (index 1 of splat0) at (14,16)
    const idxLeft = (16 * 33 + 14) * 4;
    expect(packed.splat0[idxLeft + 1]).toBeGreaterThan(100);
    // Check totalAlpha (index 2 of splat3 in 14-layer 4-slice packing)
    expect(packed.splat3[idxLeft + 2]).toBeGreaterThan(100);

    // Erase restores to empty
    for (let i = 0; i < 12; i++) {
      applyTerrainBrushStroke(edits, {
        mode: 'erase',
        worldX: -4,
        worldZ: 0,
        radius: 6,
        strength: 1.0,
      });
    }
    expect(edits.splatWeights['14,16']).toBeUndefined();
  });

  it('validates SceneDef with terrainEdits and supports batched Ctrl+Z undo/redo in editorStore', () => {
    const blank = createBlankMod();
    const store = useEditorStore.getState();
    store.loadModIntoEditor(blank);

    const sceneId = useEditorStore.getState().selectedSceneId;
    const baseScene = useEditorStore.getState().mod.scenes.find((s) => s.id === sceneId)!;
    expect(baseScene.terrainEdits).toBeUndefined();

    // Activate raise brush -> clears mutually exclusive tools
    useEditorStore.getState().setWalkablePaintTool('walkable');
    useEditorStore.getState().setTerrainBrushMode('raise');
    expect(useEditorStore.getState().terrainBrushMode).toBe('raise');
    expect(useEditorStore.getState().walkablePaintTool).toBe('off');

    // Simulate one interactive drag stroke (start + move + end)
    useEditorStore.getState().beginTransformDrag();
    useEditorStore.getState().paintTerrainAt({ x: 0, y: 0, z: 0 }, 'start', bounds);
    useEditorStore.getState().paintTerrainAt({ x: 2, y: 0, z: 0 }, 'move', bounds);
    useEditorStore.getState().endTransformDrag();

    const sculptedScene = useEditorStore
      .getState()
      .mod.scenes.find((s) => s.id === sceneId)!;
    expect(sculptedScene.terrainEdits).toBeDefined();
    expect(Object.keys(sculptedScene.terrainEdits!.heightDeltas).length).toBeGreaterThan(0);
    expect(() => SceneDefSchema.parse(sculptedScene)).not.toThrow();

    // Second stroke: surface paint
    useEditorStore.getState().setTerrainBrushMode('paint');
    useEditorStore.getState().setTerrainBrushLayer('snow');
    useEditorStore.getState().beginTransformDrag();
    useEditorStore.getState().paintTerrainAt({ x: 0, y: 0, z: 0 }, 'start', bounds);
    useEditorStore.getState().endTransformDrag();

    const paintedScene = useEditorStore
      .getState()
      .mod.scenes.find((s) => s.id === sceneId)!;
    expect(Object.keys(paintedScene.terrainEdits!.splatWeights).length).toBeGreaterThan(0);

    // Undo once removes snow paint while keeping height sculpt
    expect(useEditorStore.getState().undo()).toBe(true);
    const afterUndo1 = useEditorStore
      .getState()
      .mod.scenes.find((s) => s.id === sceneId)!;
    expect(Object.keys(afterUndo1.terrainEdits?.splatWeights ?? {}).length).toBe(0);
    expect(Object.keys(afterUndo1.terrainEdits?.heightDeltas ?? {}).length).toBeGreaterThan(0);

    // Undo twice removes height sculpt cleanly
    expect(useEditorStore.getState().undo()).toBe(true);
    const afterUndo2 = useEditorStore
      .getState()
      .mod.scenes.find((s) => s.id === sceneId)!;
    expect(afterUndo2.terrainEdits).toBeUndefined();

    // Redo restores height sculpt
    expect(useEditorStore.getState().redo()).toBe(true);
    const afterRedo = useEditorStore
      .getState()
      .mod.scenes.find((s) => s.id === sceneId)!;
    expect(Object.keys(afterRedo.terrainEdits?.heightDeltas ?? {}).length).toBeGreaterThan(0);

    // Clear all terrain edits records undoable step
    useEditorStore.getState().clearAllTerrainEdits();
    expect(
      useEditorStore.getState().mod.scenes.find((s) => s.id === sceneId)?.terrainEdits
    ).toBeUndefined();
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(
      Object.keys(
        useEditorStore.getState().mod.scenes.find((s) => s.id === sceneId)?.terrainEdits
          ?.heightDeltas ?? {}
      ).length
    ).toBeGreaterThan(0);
  });
});
