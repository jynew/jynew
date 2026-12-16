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

  it('supports custom gltfUrl placement/scale, baked NPC/chest detach, sceneNodeOverrides, and asset registry', () => {
    const baseMod = createBlankMod();
    baseMod.scenes[0].npcs.push({
      id: 'baked_npc_1',
      characterId: baseMod.characters[0].id,
      displayName: '烘焙侠客',
      position: { x: 2, y: 0, z: 3 },
      rotY: 0.5,
      entityKind: 'npc',
      interactRadius: 2.8,
      hiddenByDefault: false,
      embeddedInScene: true,
      targetNodePaths: ['Root/Npc_1'],
    });
    baseMod.scenes[0].chests.push({
      id: 'baked_chest_1',
      name: '烘焙宝箱',
      position: { x: -4, y: 0, z: 1 },
      rotY: 0,
      silver: 50,
      items: [],
      embeddedInScene: true,
      targetNodePaths: ['Root/Chest_1'],
    });

    useEditorStore.getState().loadModIntoEditor(baseMod);

    // 1. Register & deduplicate external model assets
    useEditorStore.getState().registerModelAssets([
      {
        id: 'a1',
        name: '山门牌楼',
        path: 'assets/models/gate.glb',
        category: 'prop',
        format: 'glb',
      },
    ]);
    useEditorStore.getState().registerModelAssets([
      {
        id: 'a1',
        name: '山门牌楼(新)',
        path: 'assets/models/gate.glb',
        category: 'prop',
        format: 'glb',
      },
    ]);
    expect(useEditorStore.getState().mod.assets).toHaveLength(1);
    expect(useEditorStore.getState().mod.assets?.[0].name).toBe('山门牌楼(新)');

    // 2. Place custom-model prop & update its scale
    useEditorStore.getState().setPlacementTool({
      kind: 'prop',
      propKind: 'pavilion',
      gltfUrl: 'assets/models/gate.glb',
      name: '外模牌楼',
    });
    useEditorStore.getState().placeEntityAt({ x: 4, y: 0, z: -2 });
    const customProp = useEditorStore.getState().mod.scenes[0].props[0];
    expect(customProp.gltfUrl).toBe('assets/models/gate.glb');
    expect(customProp.name).toBe('外模牌楼');

    useEditorStore.getState().updateEntityTransform(
      { kind: 'prop', id: customProp.id },
      { x: 4, y: 0, z: -2 },
      { x: 0, y: 0.4, z: 0 },
      { x: 2.5, y: 2.5, z: 2.5 },
      false
    );
    expect(useEditorStore.getState().mod.scenes[0].props[0].scale).toEqual({ x: 2.5, y: 2.5, z: 2.5 });

    // 3. Baked NPC transform auto-captures bakedOrigin, and detach hides baked node
    useEditorStore.getState().updateEntityTransform(
      { kind: 'npc', id: 'baked_npc_1' },
      { x: 6, y: 0, z: 5 },
      { x: 0, y: 1.2, z: 0 },
      { x: 1.5, y: 1.5, z: 1.5 },
      false
    );
    const movedNpc = useEditorStore.getState().mod.scenes[0].npcs.find((n) => n.id === 'baked_npc_1')!;
    expect(movedNpc.bakedOrigin).toEqual({ x: 2, y: 0, z: 3, rotY: 0.5 });
    expect(movedNpc.scale).toEqual({ x: 1.5, y: 1.5, z: 1.5 });

    useEditorStore.getState().detachBakedEntity('npc', 'baked_npc_1');
    const detachedNpc = useEditorStore.getState().mod.scenes[0].npcs.find((n) => n.id === 'baked_npc_1')!;
    expect(detachedNpc.embeddedInScene).toBe(false);
    expect(detachedNpc.targetNodePaths).toBeUndefined();
    expect(detachedNpc.bakedOrigin).toBeUndefined();
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Root/Npc_1']?.visible).toBe(false);

    // 4. Deleting a baked entity also hides its baked scene nodes
    useEditorStore.getState().setSelectedTarget({ kind: 'chest', id: 'baked_chest_1' });
    useEditorStore.getState().deleteSelectedEntity();
    expect(useEditorStore.getState().mod.scenes[0].chests).toHaveLength(0);
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Root/Chest_1']?.visible).toBe(false);

    // 5. Direct sceneNode transform, toggle visibility, delete (hide), and reset
    useEditorStore.getState().updateEntityTransform(
      { kind: 'sceneNode', id: 'Root/Tree_01' },
      { x: 10, y: 1, z: -3 },
      { x: 0.1, y: 0.2, z: 0.3 },
      { x: 1.2, y: 1.2, z: 1.2 },
      false
    );
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Root/Tree_01']).toMatchObject({
      position: { x: 10, y: 1, z: -3 },
      rotation: { x: 0.1, y: 0.2, z: 0.3 },
      scale: { x: 1.2, y: 1.2, z: 1.2 },
    });

    useEditorStore.getState().updateSceneNodeOverride('Root/Tree_01', { visible: true });
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Root/Tree_01']?.visible).toBe(true);

    useEditorStore.getState().setSelectedTarget({ kind: 'sceneNode', id: 'Root/Tree_01' });
    useEditorStore.getState().deleteSelectedEntity();
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Root/Tree_01']?.visible).toBe(false);

    useEditorStore.getState().resetSceneNodeOverride('Root/Tree_01');
    expect(useEditorStore.getState().mod.scenes[0].sceneNodeOverrides?.['Root/Tree_01']).toBeUndefined();

    // 6. Remove asset entry
    useEditorStore.getState().removeModelAsset('assets/models/gate.glb');
    expect(useEditorStore.getState().mod.assets).toHaveLength(0);

    // 7. Duplicate selected sceneNode into an independent #node= prop
    const modWithGlb = createBlankMod();
    modWithGlb.scenes[0].sceneGltfUrl = '/assets/jyx2-3d/scenes/sample/00_mochuanlinju.glb';
    useEditorStore.getState().loadModIntoEditor(modWithGlb);
    useEditorStore.getState().setSelectedTarget({
      kind: 'sceneNode',
      id: 'Level/Bake/Static/Others/Sark_4 (1)',
    });
    useEditorStore.getState().duplicateSelectedEntity({ x: -12, y: 0.5, z: 3 });
    expect(useEditorStore.getState().mod.scenes[0].props).toHaveLength(1);
    const dupNodeProp = useEditorStore.getState().mod.scenes[0].props[0];
    expect(dupNodeProp.gltfUrl).toBe(
      '/assets/jyx2-3d/scenes/sample/00_mochuanlinju.glb#node=Level%2FBake%2FStatic%2FOthers%2FSark_4%20(1)'
    );
    expect(dupNodeProp.position).toEqual({ x: -10.5, y: 0.5, z: 4.5 });
    expect(useEditorStore.getState().selectedTarget).toEqual({ kind: 'prop', id: dupNodeProp.id });

    // 8. WYSIWYG placement carries ghost yaw rotation into stamped prop, NPC, and chest
    useEditorStore.getState().setPlacementTool({
      kind: 'prop',
      propKind: 'rock',
      gltfUrl: '/assets/jyx2-3d/scenes/sample/00_mochuanlinju.glb#node=Table_1',
      name: '旋转木桌',
    });
    useEditorStore.getState().placeEntityAt({ x: 3, y: 0, z: 4 }, 1.571);
    const rotatedProp = useEditorStore.getState().mod.scenes[0].props[1];
    expect(rotatedProp.rotation.y).toBeCloseTo(1.571, 3);

    useEditorStore.getState().setPlacementTool({
      kind: 'chest',
      name: '旋转秘宝',
      silver: 250,
    });
    useEditorStore.getState().placeEntityAt({ x: 5, y: 0, z: 6 }, 0.785);
    const rotatedChest = useEditorStore.getState().mod.scenes[0].chests.at(-1)!;
    expect(rotatedChest.rotY).toBeCloseTo(0.785, 3);
  });
});
