import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyTerrainBrushStroke,
  createDefaultTerrainEdits,
  getEffectiveTerrainLayers,
  hasAnyTerrainEdits,
  hasAnyTerrainPaintWeights,
  packTerrainSplatBuffers,
} from '../editor/terrainBrush';
import { findAssetReferences } from '../mod/assetUsage';
import { SceneDefSchema } from '../schema/modSchema';
import { createBlankMod } from '../../data/blankMod';
import { useEditorStore } from '../../store/editorStore';
import { isWalkableSurfaceMesh } from '../../engine/character/CharacterController';
import {
  NAV_AREA_NORMAL,
  NavMeshPathfinder,
} from '../../engine/character/NavMeshPathfinder';
import { SceneVfxSystem } from '../../engine/pipeline/SceneVfxSystem';
import { isTreeNodeName } from '../../engine/pipeline/NativeSceneComposer';

describe('Row 328: butterflies VFX & non-WorldMap boat shore sampling', () => {
  it('creates, updates, hides, and disposes butterfly SceneVfx emitters', () => {
    const vfx = new SceneVfxSystem([
      {
        id: 'test_butterflies',
        kind: 'butterflies',
        position: { x: 2.1, y: 5.2, z: -6.3 },
        color: '#ffffff',
        opacity: 0.95,
        size: 0.34,
        speed: 1.1,
        lifetime: 6,
        spread: 5.5,
        maxParticles: 12,
        prewarm: true,
      },
    ]);
    expect(vfx.getEmitterIds()).toEqual(['test_butterflies']);
    expect(vfx.isEmitterVisible('test_butterflies')).toBe(true);
    vfx.update(0.05, null);
    vfx.setEmitterVisible('test_butterflies', false);
    expect(vfx.isEmitterVisible('test_butterflies')).toBe(false);
    vfx.dispose();
  });

  it('filters underwater area-0 lakebed triangles when minY is passed to samplePosition', () => {
    // Two overlapping area-0 triangles: lakebed at y=2.04 (closer horizontally) and dry shore at y=5.04
    const nav = new NavMeshPathfinder({
      vertices: [
        0, 2.04, 0,   4, 2.04, 0,   0, 2.04, 4,
        1.5, 5.04, 0, 5.5, 5.04, 0, 1.5, 5.04, 4,
      ],
      indices: [0, 1, 2, 3, 4, 5],
      areas: [0, 0],
    });
    const withoutMinY = nav.samplePosition({ x: 1.0, y: 4.3, z: 1.0 }, 3, NAV_AREA_NORMAL);
    expect(withoutMinY?.y).toBeCloseTo(2.04, 1);

    const withMinY = nav.samplePosition({ x: 1.0, y: 4.3, z: 1.0 }, 3, NAV_AREA_NORMAL, 4.55);
    expect(withMinY).not.toBeNull();
    expect(withMinY!.y).toBeCloseTo(5.04, 1);
  });
});

describe('Row 329: tree walkability isolation & spatial-hashed static obstacles', () => {
  it('excludes foliage material kinds and non-walkable tree subtrees from walking surfaces', () => {
    const root = new THREE.Group();
    const tree = new THREE.Group();
    tree.name = 'Plane_Tree_1';
    const trunk = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ name: 'TrunkBark' })
    );
    trunk.userData.isNonWalkableSurface = true;
    tree.add(trunk);
    root.add(tree);
    expect(isTreeNodeName(tree.name)).toBe(true);
    expect(isWalkableSurfaceMesh(trunk, root)).toBe(false);

    const foliageMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(),
      new THREE.MeshLambertMaterial({ name: 'LeafCard' })
    );
    foliageMesh.material.userData.jyx2Converted = 'foliage';
    root.add(foliageMesh);
    expect(isWalkableSurfaceMesh(foliageMesh, root)).toBe(false);

    // Child mesh under a non-walkable ancestor batch/group is also excluded
    const holder = new THREE.Group();
    holder.userData.isNonWalkableSurface = true;
    const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    holder.add(child);
    root.add(holder);
    expect(isWalkableSurfaceMesh(child, root)).toBe(false);
  });

  it('indexes 3,500 static tree capsule obstacles via spatial grid and blocks tree centers while keeping corridors open', () => {
    const nav = new NavMeshPathfinder({
      vertices: [-100, 0, -100, 100, 0, -100, 100, 0, 100, -100, 0, 100],
      indices: [0, 1, 2, 0, 2, 3],
      areas: [0, 0],
    });
    const obs = [];
    for (let i = 0; i < 3500; i++) {
      const col = i % 70;
      const row = Math.floor(i / 70);
      obs.push({
        nodePath: `__worldTree_${i}`,
        shape: 'capsule' as const,
        carve: true,
        activeByDefault: true,
        center: [-80 + col * 2.2, 0, -80 + row * 2.2] as [number, number, number],
        halfExtents: [0.42, 1.5, 0.42] as [number, number, number],
        axisX: [1, 0] as [number, number],
        axisZ: [0, 1] as [number, number],
      });
    }
    nav.addStaticObstacles(obs);
    // Tree center is blocked
    expect(nav.isBlockedByObstacle(-80, -80, 0)).toBe(true);
    // Corridor midpoint between two trees (2.2m apart, clearance 1.1m > 0.42+0.35=0.77m) is open
    expect(nav.isBlockedByObstacle(-78.9, -80, 0)).toBe(false);
    // 1,000 queries stay fast with spatial grid
    const t0 = performance.now();
    for (let q = 0; q < 1000; q++) {
      nav.isBlockedByObstacle(-78.9 + (q % 10) * 2.2, -80 + (q % 5) * 2.2, 0);
    }
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe('Issue #1562: custom terrain paint textures & 14-layer packing', () => {
  const bounds = { minX: -32, maxX: 32, minZ: -32, maxZ: 32 };

  it('supports built-in texture overrides, custom layers, 4-slice splat packing, and assetUsage tracking', () => {
    const edits = createDefaultTerrainEdits(bounds, 32);
    edits.layerTextures = { grass: 'assets/terrain/my_grass.png' };
    edits.customLayers = [
      {
        id: 'custom_1',
        label: '青苔石阶',
        swatch: '#5e7f5a',
        textureUrl: 'assets/terrain/moss.png',
      },
    ];
    expect(hasAnyTerrainEdits(edits)).toBe(true);
    expect(hasAnyTerrainPaintWeights(edits)).toBe(false);

    const layers = getEffectiveTerrainLayers(edits);
    expect(layers).toHaveLength(7);
    expect(layers[0].textureUrl).toBe('assets/terrain/my_grass.png');
    expect(layers[6].id).toBe('custom_1');
    expect(layers[6].slot).toBe(6);

    for (let i = 0; i < 4; i++) {
      applyTerrainBrushStroke(edits, {
        mode: 'paint',
        worldX: 0,
        worldZ: 0,
        radius: 4,
        strength: 0.9,
        layer: 'custom_1',
      });
    }
    expect(hasAnyTerrainPaintWeights(edits)).toBe(true);
    expect(edits.splatWeights['16,16']?.custom_1 ?? 0).toBeGreaterThan(0.5);

    const packed = packTerrainSplatBuffers(edits);
    expect(packed.layerCount).toBe(7);
    const idx = (16 * 33 + 16) * 4;
    // Slot 6 lives in splat1 channel 2 (index 6 - 4 = 2)
    expect(packed.splat1[idx + 2]).toBeGreaterThan(120);
    // totalAlpha lives in splat3 channel 2
    expect(packed.splat3[idx + 2]).toBeGreaterThan(120);

    const blank = createBlankMod();
    blank.scenes[0].terrainEdits = edits;
    expect(() => SceneDefSchema.parse(blank.scenes[0])).not.toThrow();

    const refsMoss = findAssetReferences(blank, {
      path: 'assets/terrain/moss.png',
    });
    expect(refsMoss.length).toBeGreaterThan(0);

    const refsGrass = findAssetReferences(blank, {
      path: 'assets/terrain/my_grass.png',
    });
    expect(refsGrass.length).toBeGreaterThan(0);
  });

  it('supports editorStore add/override/remove custom terrain layers with undo/redo', () => {
    const blank = createBlankMod();
    useEditorStore.getState().loadModIntoEditor(blank);
    const sceneId = useEditorStore.getState().selectedSceneId;

    useEditorStore.getState().setTerrainLayerTexture('grass', 'assets/terrain/g1.png', bounds);
    let scene = useEditorStore.getState().mod.scenes.find((s) => s.id === sceneId)!;
    expect(scene.terrainEdits?.layerTextures?.grass).toBe('assets/terrain/g1.png');

    const newId = useEditorStore.getState().addCustomTerrainLayer(
      { label: '落叶', swatch: '#b56e35', textureUrl: 'assets/terrain/leaves.png' },
      bounds
    );
    expect(newId).toBe('custom_1');
    expect(useEditorStore.getState().terrainBrushLayer).toBe('custom_1');

    useEditorStore.getState().updateCustomTerrainLayer('custom_1', { label: '秋日落叶' });
    scene = useEditorStore.getState().mod.scenes.find((s) => s.id === sceneId)!;
    expect(scene.terrainEdits?.customLayers?.[0]?.label).toBe('秋日落叶');

    useEditorStore.getState().removeCustomTerrainLayer('custom_1');
    scene = useEditorStore.getState().mod.scenes.find((s) => s.id === sceneId)!;
    expect(scene.terrainEdits?.customLayers).toBeUndefined();
    expect(useEditorStore.getState().terrainBrushLayer).toBe('grass');

    expect(useEditorStore.getState().undo()).toBe(true);
    scene = useEditorStore.getState().mod.scenes.find((s) => s.id === sceneId)!;
    expect(scene.terrainEdits?.customLayers?.[0]?.id).toBe('custom_1');
  });
});
