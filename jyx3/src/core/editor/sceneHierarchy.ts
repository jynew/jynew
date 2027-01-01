/**
 * Pure Unity-style Scene Hierarchy tree model, filtering, ancestor resolution,
 * and range selection utilities. Zero React/Three/DOM dependencies.
 */
import type { ModPackage, SceneDef } from '../schema/modSchema';
import { t as tr } from '../i18n';

export type HierarchyTargetKind =
  | 'prop'
  | 'npc'
  | 'chest'
  | 'portal'
  | 'trigger'
  | 'light'
  | 'spawn'
  | 'sceneNode'
  | 'waypoint';

export interface HierarchyTargetRef {
  kind: HierarchyTargetKind;
  id: string;
}

export type SceneGlbNodeKind = 'group' | 'mesh' | 'terrain' | 'water' | 'light';

export interface SceneGlbHierarchyNode {
  nodePath: string;
  name: string;
  displayName: string;
  nodeKind: SceneGlbNodeKind;
  visible: boolean;
  overridden?: boolean;
  meshCount: number;
  entityRef?: { kind: 'npc' | 'chest' | 'portal'; id: string };
  children: SceneGlbHierarchyNode[];
}

export type HierarchyRowKind =
  | 'scene-root'
  | 'folder'
  | 'system-camera'
  | 'system-lighting'
  | 'system-terrain'
  | 'system-navmesh'
  | 'system-water'
  | 'spawn'
  | 'npc'
  | 'chest'
  | 'portal'
  | 'trigger'
  | 'light'
  | 'prop'
  | 'sceneNode';

export interface SceneHierarchyNode {
  id: string;
  label: string;
  subtitle?: string;
  kind: HierarchyRowKind;
  target?: HierarchyTargetRef;
  visible?: boolean;
  overridden?: boolean;
  baked?: boolean;
  hasCustomModel?: boolean;
  badge?: string;
  count?: number;
  renameable?: boolean;
  canToggleVisibility?: boolean;
  systemAction?: 'scene' | 'lighting' | 'terrain' | 'navmesh' | 'camera';
  children: SceneHierarchyNode[];
}

export interface FlatHierarchyRow {
  node: SceneHierarchyNode;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  parentId: string | null;
}

export type HierarchyTypeFilter =
  | 'all'
  | 'npc'
  | 'chest'
  | 'portal'
  | 'trigger'
  | 'light'
  | 'prop'
  | 'sceneNode'
  | 'overridden';

export interface BuildSceneHierarchyInput {
  scene: SceneDef;
  mod: ModPackage;
  glbTree: SceneGlbHierarchyNode[];
  hasTerrain: boolean;
  hasWater?: boolean;
  walkableCellsCount: number;
}

export function hierarchyTargetKey(target: HierarchyTargetRef): string {
  return `${target.kind}:${target.id}`;
}

export function buildSceneHierarchyTree(input: BuildSceneHierarchyInput): SceneHierarchyNode {
  const { scene, mod, glbTree, hasTerrain, hasWater, walkableCellsCount } = input;
  const charMap = new Map(mod.characters.map((c) => [c.id, c]));
  const sceneNameMap = new Map(mod.scenes.map((s) => [s.id, s.name]));
  const overrides = scene.sceneNodeOverrides ?? {};

  // 1. Environment & Systems
  const systemChildren: SceneHierarchyNode[] = [
    {
      id: 'sys:camera',
      label: 'Main Camera',
      subtitle: scene.isWorldMap ? tr('大地图俯视') : tr('场景漫游视角'),
      kind: 'system-camera',
      systemAction: 'camera',
      children: [],
    },
    {
      id: 'sys:lighting',
      label: tr('光照与后处理'),
      subtitle: tr('主题: {theme}', { theme: scene.theme }),
      kind: 'system-lighting',
      systemAction: 'lighting',
      children: [],
    },
  ];

  if (hasTerrain) {
    const hCount = Object.keys(scene.terrainEdits?.heightDeltas ?? {}).length;
    const sCount = Object.keys(scene.terrainEdits?.splatWeights ?? {}).length;
    systemChildren.push({
      id: 'sys:terrain',
      label: 'Terrain',
      subtitle:
        hCount > 0 || sCount > 0 ? tr('高度 {hCount} / 涂刷 {sCount}', { hCount, sCount }) : `${scene.groundSize}m`,
      kind: 'system-terrain',
      overridden: hCount > 0 || sCount > 0,
      systemAction: 'terrain',
      children: [],
    });
  }

  systemChildren.push({
    id: 'sys:navmesh',
    label: 'NavMesh & Walkable',
    subtitle: walkableCellsCount > 0 ? tr('手绘 {walkableCellsCount} 格', { walkableCellsCount }) : tr('自动碰撞'),
    kind: 'system-navmesh',
    overridden: walkableCellsCount > 0,
    systemAction: 'navmesh',
    children: [],
  });

  if (hasWater) {
    systemChildren.push({
      id: 'sys:water',
      label: 'Water Surface',
      subtitle: tr('实时水面'),
      kind: 'system-water',
      systemAction: 'scene',
      children: [],
    });
  }

  const lightNodes: SceneHierarchyNode[] = (scene.lights ?? []).map((l) => ({
    id: `light:${l.id}`,
    label: l.name,
    subtitle: `${l.type} · ${l.intensity.toFixed(1)}`,
    kind: 'light',
    target: { kind: 'light', id: l.id },
    visible: l.enabled !== false,
    canToggleVisibility: true,
    renameable: true,
    badge: l.sourceGltfUrl ? 'GLB' : undefined,
    children: [],
  }));

  if (lightNodes.length > 0) {
    systemChildren.push({
      id: 'folder:lights',
      label: 'Scene Lights',
      subtitle: tr('自定义灯光'),
      kind: 'folder',
      count: lightNodes.length,
      children: lightNodes,
    });
  }

  const envFolder: SceneHierarchyNode = {
    id: 'folder:environment',
    label: 'Environment',
    subtitle: tr('环境与系统'),
    kind: 'folder',
    count: systemChildren.length,
    children: systemChildren,
  };

  // 2. Interactive Entities
  const npcNodes: SceneHierarchyNode[] = scene.npcs.map((n) => {
    const ch = charMap.get(n.characterId);
    const label = n.displayName || ch?.name || n.characterId;
    return {
      id: `npc:${n.id}`,
      label,
      subtitle: n.eventId ? n.eventId : n.characterId,
      kind: 'npc',
      target: { kind: 'npc', id: n.id },
      visible: !n.hiddenByDefault,
      canToggleVisibility: true,
      baked: Boolean(n.embeddedInScene),
      hasCustomModel: Boolean(n.gltfUrl),
      renameable: true,
      badge: n.entityKind && n.entityKind !== 'npc' ? n.entityKind : undefined,
      children: [],
    };
  });

  const chestNodes: SceneHierarchyNode[] = scene.chests.map((c) => ({
    id: `chest:${c.id}`,
    label: c.name,
    subtitle:
      c.items.length > 0 || c.silver > 0
        ? `${c.silver > 0 ? tr('{silver}两', { silver: c.silver }) : ''}${c.silver > 0 && c.items.length > 0 ? ' · ' : ''}${c.items.length > 0 ? tr('{itemsCount}件物品', { itemsCount: c.items.length }) : ''}`
        : c.id,
    kind: 'chest',
    target: { kind: 'chest', id: c.id },
    visible: true,
    baked: Boolean(c.embeddedInScene),
    hasCustomModel: Boolean(c.gltfUrl),
    renameable: true,
    badge: c.isLocked ? tr('锁') : undefined,
    children: [],
  }));

  const portalNodes: SceneHierarchyNode[] = scene.portals.map((p) => ({
    id: `portal:${p.id}`,
    label: p.label,
    subtitle: `→ ${sceneNameMap.get(p.targetSceneId) ?? p.targetSceneId}`,
    kind: 'portal',
    target: { kind: 'portal', id: p.id },
    visible: !p.hiddenByDefault,
    canToggleVisibility: true,
    renameable: true,
    children: [],
  }));

  const triggerNodes: SceneHierarchyNode[] = scene.triggers.map((t) => ({
    id: `trigger:${t.id}`,
    label: t.name,
    subtitle: t.eventId,
    kind: 'trigger',
    target: { kind: 'trigger', id: t.id },
    visible: true,
    renameable: true,
    badge: t.autoTrigger ? tr('自动') : undefined,
    children: [],
  }));

  const entitiesFolder: SceneHierarchyNode = {
    id: 'folder:entities',
    label: 'Gameplay Entities',
    subtitle: tr('交互实体'),
    kind: 'folder',
    count: 1 + npcNodes.length + chestNodes.length + portalNodes.length + triggerNodes.length,
    children: [
      {
        id: 'spawn:spawnPoint',
        label: 'Player Spawn',
        subtitle: `(${scene.spawnPoint.x}, ${scene.spawnPoint.z})`,
        kind: 'spawn',
        target: { kind: 'spawn', id: 'spawnPoint' },
        visible: true,
        children: [],
      },
      {
        id: 'folder:npcs',
        label: 'NPCs',
        kind: 'folder',
        count: npcNodes.length,
        children: npcNodes,
      },
      {
        id: 'folder:chests',
        label: 'Chests',
        kind: 'folder',
        count: chestNodes.length,
        children: chestNodes,
      },
      {
        id: 'folder:portals',
        label: 'Portals',
        kind: 'folder',
        count: portalNodes.length,
        children: portalNodes,
      },
      {
        id: 'folder:triggers',
        label: 'Triggers',
        kind: 'folder',
        count: triggerNodes.length,
        children: triggerNodes,
      },
    ],
  };

  // 3. Placed 3D Props & Models
  const propNodes: SceneHierarchyNode[] = scene.props.map((p) => ({
    id: `prop:${p.id}`,
    label: p.name,
    subtitle: p.gltfUrl ? '3D Model' : p.kind,
    kind: 'prop',
    target: { kind: 'prop', id: p.id },
    visible: true,
    hasCustomModel: Boolean(p.gltfUrl),
    renameable: true,
    children: [],
  }));

  const propsFolder: SceneHierarchyNode = {
    id: 'folder:props',
    label: 'Placed Props',
    subtitle: tr('摆放物体'),
    kind: 'folder',
    count: propNodes.length,
    children: propNodes,
  };

  // 4. Scene GLB Native 3D Hierarchy Tree
  const convertGlbNode = (n: SceneGlbHierarchyNode): SceneHierarchyNode => {
    const ov = overrides[n.nodePath];
    const effectiveVisible = ov?.visible !== undefined ? ov.visible : n.visible;
    const isOverridden = Boolean(ov || n.overridden);
    return {
      id: `sceneNode:${n.nodePath}`,
      label: n.displayName || n.name,
      subtitle: n.displayName !== n.name ? n.name : undefined,
      kind: 'sceneNode',
      target: { kind: 'sceneNode', id: n.nodePath },
      visible: effectiveVisible,
      canToggleVisibility: true,
      overridden: isOverridden,
      badge: n.meshCount > 0 && n.children.length > 0 ? `${n.meshCount}` : undefined,
      children: n.children.map(convertGlbNode),
    };
  };

  const rootChildren: SceneHierarchyNode[] = [envFolder, entitiesFolder, propsFolder];

  if (glbTree.length > 0) {
    const convertedGlb = glbTree.map(convertGlbNode);
    const totalGlbMeshes = glbTree.reduce((sum, n) => sum + Math.max(1, n.meshCount), 0);
    rootChildren.push({
      id: 'folder:sceneGlb',
      label: scene.unitySceneName || 'Scene 3D Hierarchy',
      subtitle: tr('实景 3D 层级'),
      kind: 'folder',
      count: totalGlbMeshes,
      children: convertedGlb,
    });
  } else if (Object.keys(overrides).length > 0) {
    const overrideNodes: SceneHierarchyNode[] = Object.entries(overrides).map(([nodePath, ov]) => ({
      id: `sceneNode:${nodePath}`,
      label: nodePath.split('/').pop() || nodePath,
      subtitle: nodePath,
      kind: 'sceneNode',
      target: { kind: 'sceneNode', id: nodePath },
      visible: ov.visible ?? true,
      canToggleVisibility: true,
      overridden: true,
      children: [],
    }));
    rootChildren.push({
      id: 'folder:sceneGlb',
      label: 'Scene Node Overrides',
      subtitle: tr('已覆盖节点'),
      kind: 'folder',
      count: overrideNodes.length,
      children: overrideNodes,
    });
  }

  return {
    id: `scene:${scene.id}`,
    label: scene.name,
    subtitle: scene.id,
    kind: 'scene-root',
    systemAction: 'scene',
    children: rootChildren,
  };
}

/**
 * Parses Unity-style search queries supporting optional `t:<type>` prefix
 * (e.g., `t:npc`, `t:chest`, `t:prop`, `t:portal`, `t:trigger`, `t:mesh`, `t:override`).
 */
export function parseHierarchySearchQuery(
  rawQuery: string,
  explicitFilter: HierarchyTypeFilter
): { text: string; typeFilter: HierarchyTypeFilter } {
  let typeFilter = explicitFilter;
  const tokens = rawQuery.trim().split(/\s+/).filter(Boolean);
  const rest: string[] = [];

  for (const tok of tokens) {
    const m = tok.match(/^t:([a-zA-Z]+)$/i);
    if (m) {
      const kind = m[1].toLowerCase();
      if (kind === 'npc' || kind === 'npcs') typeFilter = 'npc';
      else if (kind === 'chest' || kind === 'chests') typeFilter = 'chest';
      else if (kind === 'portal' || kind === 'portals') typeFilter = 'portal';
      else if (kind === 'trigger' || kind === 'triggers') typeFilter = 'trigger';
      else if (kind === 'prop' || kind === 'props') typeFilter = 'prop';
      else if (kind === 'mesh' || kind === 'node' || kind === 'scenenode' || kind === 'glb') {
        typeFilter = 'sceneNode';
      } else if (kind === 'override' || kind === 'overridden' || kind === 'modified') {
        typeFilter = 'overridden';
      } else if (kind === 'all') {
        typeFilter = 'all';
      }
      continue;
    }
    rest.push(tok);
  }

  return {
    text: rest.join(' ').toLowerCase(),
    typeFilter,
  };
}

function matchesTypeFilter(node: SceneHierarchyNode, filter: HierarchyTypeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'overridden') return Boolean(node.overridden);
  return node.kind === filter;
}

/**
 * Filters a hierarchy tree while preserving ancestor branches of any matching descendant.
 */
export function filterSceneHierarchyTree(
  root: SceneHierarchyNode,
  rawQuery: string,
  explicitFilter: HierarchyTypeFilter
): { tree: SceneHierarchyNode; isFiltered: boolean; matchCount: number } {
  const { text, typeFilter } = parseHierarchySearchQuery(rawQuery, explicitFilter);
  const isFiltered = Boolean(text) || typeFilter !== 'all';
  if (!isFiltered) {
    return { tree: root, isFiltered: false, matchCount: 0 };
  }

  let matchCount = 0;

  const filterNode = (node: SceneHierarchyNode): SceneHierarchyNode | null => {
    const filteredChildren: SceneHierarchyNode[] = [];
    for (const ch of node.children) {
      const kept = filterNode(ch);
      if (kept) filteredChildren.push(kept);
    }

    const haystack = `${node.label} ${node.subtitle ?? ''} ${node.target?.id ?? ''} ${node.badge ?? ''}`.toLowerCase();
    const selfTextMatch = !text || haystack.includes(text);
    const selfTypeMatch = matchesTypeFilter(node, typeFilter);
    const isStructural = node.kind === 'folder' || node.kind === 'scene-root';

    const selfMatched = !isStructural && selfTextMatch && selfTypeMatch;
    if (selfMatched) {
      matchCount++;
      return {
        ...node,
        children: filteredChildren.length > 0 ? filteredChildren : node.children,
      };
    }

    if (filteredChildren.length > 0) {
      return {
        ...node,
        children: filteredChildren,
      };
    }

    return null;
  };

  const result = filterNode(root);
  return {
    tree: result ?? { ...root, children: [] },
    isFiltered: true,
    matchCount,
  };
}

/**
 * Flattens the visible portion of the hierarchy tree according to `expandedIds`.
 * When `forceExpandAll` is true (e.g. during search), expands all non-empty branches.
 */
export function flattenHierarchyTree(
  root: SceneHierarchyNode,
  expandedIds: ReadonlySet<string>,
  opts?: { forceExpandAll?: boolean; maxRows?: number }
): { rows: FlatHierarchyRow[]; truncated: boolean } {
  const forceExpand = Boolean(opts?.forceExpandAll);
  const maxRows = opts?.maxRows ?? 1200;
  const rows: FlatHierarchyRow[] = [];
  let truncated = false;

  const visit = (node: SceneHierarchyNode, depth: number, parentId: string | null) => {
    if (rows.length >= maxRows) {
      truncated = true;
      return;
    }
    const hasChildren = node.children.length > 0;
    const expanded = hasChildren && (forceExpand || depth === 0 || expandedIds.has(node.id));
    rows.push({ node, depth, hasChildren, expanded, parentId });
    if (expanded) {
      for (const ch of node.children) {
        visit(ch, depth + 1, node.id);
        if (truncated) return;
      }
    }
  };

  visit(root, 0, null);
  return { rows, truncated };
}

/**
 * Finds all ancestor node IDs leading to a given `target` so the tree can
 * auto-expand and reveal objects clicked inside the 3D viewport.
 */
export function findAncestorIdsForTarget(
  root: SceneHierarchyNode,
  target: HierarchyTargetRef
): string[] | null {
  const targetKey = hierarchyTargetKey(target);
  const path: string[] = [];

  const dfs = (node: SceneHierarchyNode): boolean => {
    if (node.target && hierarchyTargetKey(node.target) === targetKey) {
      return true;
    }
    for (const ch of node.children) {
      path.push(node.id);
      if (dfs(ch)) return true;
      path.pop();
    }
    return false;
  };

  return dfs(root) ? path : null;
}

/**
 * Computes Shift+Click contiguous target selection across flattened visible rows.
 */
export function computeHierarchyRangeSelection(
  rows: FlatHierarchyRow[],
  anchorKey: string | null,
  clickedKey: string
): HierarchyTargetRef[] {
  const selectable = rows
    .map((r) => r.node.target)
    .filter((t): t is HierarchyTargetRef => Boolean(t));
  const clickIdx = selectable.findIndex((t) => hierarchyTargetKey(t) === clickedKey);
  if (clickIdx < 0) return [];
  if (!anchorKey) return [selectable[clickIdx]];
  const anchorIdx = selectable.findIndex((t) => hierarchyTargetKey(t) === anchorKey);
  if (anchorIdx < 0) return [selectable[clickIdx]];
  const lo = Math.min(anchorIdx, clickIdx);
  const hi = Math.max(anchorIdx, clickIdx);
  return selectable.slice(lo, hi + 1);
}
