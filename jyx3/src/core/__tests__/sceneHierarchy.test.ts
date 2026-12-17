import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import {
  buildSceneHierarchyTree,
  computeHierarchyRangeSelection,
  filterSceneHierarchyTree,
  findAncestorIdsForTarget,
  flattenHierarchyTree,
  parseHierarchySearchQuery,
  type SceneGlbHierarchyNode,
} from '../editor/sceneHierarchy';

describe('Unity-style Scene Hierarchy Builder & Query Engine', () => {
  const makeFixture = () => {
    const mod = createBlankMod();
    const scene = mod.scenes[0];
    scene.npcs.push({
      id: 'npc_guo',
      characterId: mod.characters[0].id,
      displayName: '郭靖',
      position: { x: 2, y: 0, z: 3 },
      rotY: 0,
      interactRadius: 2.8,
      hiddenByDefault: false,
    });
    scene.chests.push({
      id: 'chest_1',
      name: '玄铁宝箱',
      position: { x: -2, y: 0, z: 1 },
      rotY: 0,
      items: [],
      silver: 200,
    });
    scene.props.push({
      id: 'prop_pav',
      name: '竹林凉亭',
      kind: 'pavilion',
      position: { x: 0, y: 0, z: -4 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    });
    scene.sceneNodeOverrides = {
      'Level/Static/Wall1/Cube_01': { visible: false },
    };

    const glbTree: SceneGlbHierarchyNode[] = [
      {
        nodePath: 'Level',
        name: 'Level',
        displayName: 'Level',
        nodeKind: 'group',
        visible: true,
        meshCount: 2,
        children: [
          {
            nodePath: 'Level/Static',
            name: 'Static',
            displayName: 'Static',
            nodeKind: 'group',
            visible: true,
            meshCount: 2,
            children: [
              {
                nodePath: 'Level/Static/Wall1',
                name: 'Wall1',
                displayName: 'Wall1',
                nodeKind: 'group',
                visible: true,
                meshCount: 2,
                children: [
                  {
                    nodePath: 'Level/Static/Wall1/Cube_01',
                    name: 'Cube_01',
                    displayName: '砖石墙段 (Cube_01)',
                    nodeKind: 'mesh',
                    visible: true,
                    meshCount: 1,
                    children: [],
                  },
                  {
                    nodePath: 'Level/Static/Wall1/Door_01',
                    name: 'Door_01',
                    displayName: '木门建筑 (Door_01)',
                    nodeKind: 'mesh',
                    visible: true,
                    meshCount: 1,
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    ];

    return { mod, scene, glbTree };
  };

  it('builds complete scene tree with Environment, Entities, Props, and nested GLB nodes', () => {
    const { mod, scene, glbTree } = makeFixture();
    const tree = buildSceneHierarchyTree({
      scene,
      mod,
      glbTree,
      hasTerrain: true,
      hasWater: true,
      walkableCellsCount: 4,
    });

    expect(tree.kind).toBe('scene-root');
    expect(tree.children.map((c) => c.id)).toEqual([
      'folder:environment',
      'folder:entities',
      'folder:props',
      'folder:sceneGlb',
    ]);

    const env = tree.children[0];
    expect(env.children.map((c) => c.id)).toContain('sys:camera');
    expect(env.children.map((c) => c.id)).toContain('sys:lighting');
    expect(env.children.map((c) => c.id)).toContain('sys:terrain');
    expect(env.children.map((c) => c.id)).toContain('sys:navmesh');
    expect(env.children.map((c) => c.id)).toContain('sys:water');

    // Ancestor resolution for deeply nested GLB node
    const ancestors = findAncestorIdsForTarget(tree, {
      kind: 'sceneNode',
      id: 'Level/Static/Wall1/Cube_01',
    });
    expect(ancestors).toEqual([
      'scene:' + scene.id,
      'folder:sceneGlb',
      'sceneNode:Level',
      'sceneNode:Level/Static',
      'sceneNode:Level/Static/Wall1',
    ]);
  });

  it('parses Unity t:<type> filters and preserves ancestor paths when filtering', () => {
    expect(parseHierarchySearchQuery('t:npc 郭靖', 'all')).toEqual({
      text: '郭靖',
      typeFilter: 'npc',
    });
    expect(parseHierarchySearchQuery('t:override', 'all')).toEqual({
      text: '',
      typeFilter: 'overridden',
    });

    const { mod, scene, glbTree } = makeFixture();
    const tree = buildSceneHierarchyTree({
      scene,
      mod,
      glbTree,
      hasTerrain: true,
      hasWater: false,
      walkableCellsCount: 0,
    });

    const filtered = filterSceneHierarchyTree(tree, 't:mesh Door_01', 'all');
    expect(filtered.isFiltered).toBe(true);
    expect(filtered.matchCount).toBe(1);

    const flat = flattenHierarchyTree(filtered.tree, new Set(), { forceExpandAll: true });
    expect(flat.rows.some((r) => r.node.id === 'sceneNode:Level/Static/Wall1/Door_01')).toBe(true);
    expect(flat.rows.some((r) => r.node.id === 'npc:npc_guo')).toBe(false);
  });

  it('computes contiguous Shift+Click range selection across visible rows', () => {
    const { mod, scene, glbTree } = makeFixture();
    const tree = buildSceneHierarchyTree({
      scene,
      mod,
      glbTree,
      hasTerrain: false,
      hasWater: false,
      walkableCellsCount: 0,
    });
    const flat = flattenHierarchyTree(tree, new Set(), { forceExpandAll: true });
    const range = computeHierarchyRangeSelection(flat.rows, 'spawn:spawnPoint', 'prop:prop_pav');
    expect(range.map((t) => `${t.kind}:${t.id}`)).toEqual([
      'spawn:spawnPoint',
      'npc:npc_guo',
      'chest:chest_1',
      'prop:prop_pav',
    ]);
  });
});
