/**
 * Pure TypeScript dockable & resizable split-tree layout engine for the JYX3 MOD Editor.
 * Zero DOM/React dependencies — safe for `src/core/` and Vitest unit tests.
 */

export type DockDirection = 'horizontal' | 'vertical';
export type DockDropZone = 'left' | 'right' | 'top' | 'bottom' | 'center';

export interface DockSplitNode {
  type: 'split';
  id: string;
  direction: DockDirection;
  /** Fractional sizes for each child (same length as `children`, sums to 1). */
  sizes: number[];
  children: DockNode[];
}

export interface DockTabsNode {
  type: 'tabs';
  id: string;
  panelIds: string[];
  activePanelId: string;
}

export type DockNode = DockSplitNode | DockTabsNode;

let idSeq = 1;
export function nextDockNodeId(prefix: 'split' | 'tabs'): string {
  return `${prefix}_${Date.now().toString(36)}_${(idSeq++).toString(36)}`;
}

export function createTabsNode(
  id: string,
  panelIds: string[],
  activePanelId?: string
): DockTabsNode {
  const unique = Array.from(new Set(panelIds.filter(Boolean)));
  const active =
    activePanelId && unique.includes(activePanelId) ? activePanelId : (unique[0] ?? '');
  return {
    type: 'tabs',
    id,
    panelIds: unique,
    activePanelId: active,
  };
}

export function createSplitNode(
  id: string,
  direction: DockDirection,
  children: DockNode[],
  sizes?: number[]
): DockSplitNode {
  return {
    type: 'split',
    id,
    direction,
    children,
    sizes: normalizeSizes(sizes, children.length),
  };
}

export function normalizeSizes(raw: number[] | undefined, count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [1];
  const minEach = Math.min(0.1, 0.5 / count);
  const arr =
    raw && raw.length === count
      ? raw.map((v) => (Number.isFinite(v) && v > 0 ? v : 1 / count))
      : Array.from({ length: count }, () => 1 / count);
  const sum = arr.reduce((a, b) => a + b, 0);
  const scaled = sum > 0 ? arr.map((v) => v / sum) : Array.from({ length: count }, () => 1 / count);
  const clamped = scaled.map((v) => Math.max(minEach, v));
  const clampedSum = clamped.reduce((a, b) => a + b, 0);
  return clamped.map((v) => Number((v / clampedSum).toFixed(5)));
}

export function collectDockPanelIds(node: DockNode): string[] {
  if (node.type === 'tabs') {
    return [...node.panelIds];
  }
  const out: string[] = [];
  for (const ch of node.children) {
    out.push(...collectDockPanelIds(ch));
  }
  return out;
}

export function findTabsGroupById(node: DockNode, groupId: string): DockTabsNode | null {
  if (node.type === 'tabs') {
    return node.id === groupId ? node : null;
  }
  for (const ch of node.children) {
    const found = findTabsGroupById(ch, groupId);
    if (found) return found;
  }
  return null;
}

export function findTabsGroupContainingPanel(
  node: DockNode,
  panelId: string
): DockTabsNode | null {
  if (node.type === 'tabs') {
    return node.panelIds.includes(panelId) ? node : null;
  }
  for (const ch of node.children) {
    const found = findTabsGroupContainingPanel(ch, panelId);
    if (found) return found;
  }
  return null;
}

/**
 * Cleans up a dock tree: removes empty leaves, unwraps single-child splits,
 * merges nested same-direction splits, and normalizes size fractions.
 */
export function normalizeDockTree(node: DockNode): DockNode | null {
  if (node.type === 'tabs') {
    const unique = Array.from(new Set(node.panelIds.filter(Boolean)));
    if (unique.length === 0) return null;
    const active = unique.includes(node.activePanelId) ? node.activePanelId : unique[0];
    return {
      type: 'tabs',
      id: node.id || nextDockNodeId('tabs'),
      panelIds: unique,
      activePanelId: active,
    };
  }

  const normalizedChildren: DockNode[] = [];
  const normalizedSizes: number[] = [];
  const rawSizes = normalizeSizes(node.sizes, node.children.length);

  for (let i = 0; i < node.children.length; i++) {
    const ch = normalizeDockTree(node.children[i]);
    if (!ch) continue;
    const sz = rawSizes[i] ?? 1 / node.children.length;
    if (ch.type === 'split' && ch.direction === node.direction) {
      // Flatten same-direction nested split preserving proportional sizes
      const subSizes = normalizeSizes(ch.sizes, ch.children.length);
      for (let j = 0; j < ch.children.length; j++) {
        normalizedChildren.push(ch.children[j]);
        normalizedSizes.push(sz * subSizes[j]);
      }
    } else {
      normalizedChildren.push(ch);
      normalizedSizes.push(sz);
    }
  }

  if (normalizedChildren.length === 0) return null;
  if (normalizedChildren.length === 1) return normalizedChildren[0];

  return {
    type: 'split',
    id: node.id || nextDockNodeId('split'),
    direction: node.direction,
    children: normalizedChildren,
    sizes: normalizeSizes(normalizedSizes, normalizedChildren.length),
  };
}

/**
 * Removes `panelId` from the tree without normalizing yet (caller normalizes).
 */
function removePanelRaw(node: DockNode, panelId: string): DockNode {
  if (node.type === 'tabs') {
    if (!node.panelIds.includes(panelId)) return node;
    const nextPanels = node.panelIds.filter((p) => p !== panelId);
    const nextActive =
      node.activePanelId === panelId ? (nextPanels[0] ?? '') : node.activePanelId;
    return {
      ...node,
      panelIds: nextPanels,
      activePanelId: nextActive,
    };
  }
  return {
    ...node,
    children: node.children.map((ch) => removePanelRaw(ch, panelId)),
  };
}

/**
 * Sets the active tab inside a specific `tabs` group.
 */
export function setActiveDockTab(
  root: DockNode,
  groupId: string,
  panelId: string
): DockNode {
  if (root.type === 'tabs') {
    if (root.id === groupId && root.panelIds.includes(panelId)) {
      return { ...root, activePanelId: panelId };
    }
    return root;
  }
  return {
    ...root,
    children: root.children.map((ch) => setActiveDockTab(ch, groupId, panelId)),
  };
}

/**
 * Finds the tab group containing `panelId` and activates it (returns original tree if already active or missing).
 */
export function focusDockPanel(root: DockNode, panelId: string): DockNode {
  const grp = findTabsGroupContainingPanel(root, panelId);
  if (!grp || grp.activePanelId === panelId) return root;
  return setActiveDockTab(root, grp.id, panelId);
}

/**
 * Resizes the boundary between `children[dividerIndex]` and `children[dividerIndex + 1]`
 * inside split `splitId` by `deltaFraction` (positive grows left/top, shrinks right/bottom).
 */
export function resizeDockSplit(
  root: DockNode,
  splitId: string,
  dividerIndex: number,
  deltaFraction: number,
  minFraction = 0.08
): DockNode {
  if (root.type === 'tabs') return root;
  if (root.id === splitId) {
    if (dividerIndex < 0 || dividerIndex >= root.children.length - 1) return root;
    const sizes = normalizeSizes(root.sizes, root.children.length);
    const a = sizes[dividerIndex];
    const b = sizes[dividerIndex + 1];
    const pairTotal = a + b;
    const effMin = Math.min(minFraction, pairTotal * 0.45);
    const nextA = Math.max(effMin, Math.min(pairTotal - effMin, a + deltaFraction));
    const nextB = pairTotal - nextA;
    const nextSizes = [...sizes];
    nextSizes[dividerIndex] = Number(nextA.toFixed(5));
    nextSizes[dividerIndex + 1] = Number(nextB.toFixed(5));
    return {
      ...root,
      sizes: normalizeSizes(nextSizes, root.children.length),
    };
  }
  return {
    ...root,
    children: root.children.map((ch) =>
      resizeDockSplit(ch, splitId, dividerIndex, deltaFraction, minFraction)
    ),
  };
}

/**
 * Resets the two panes adjacent to `dividerIndex` to equal sizes.
 */
export function equalizeDockDivider(
  root: DockNode,
  splitId: string,
  dividerIndex: number
): DockNode {
  if (root.type === 'tabs') return root;
  if (root.id === splitId) {
    if (dividerIndex < 0 || dividerIndex >= root.children.length - 1) return root;
    const sizes = normalizeSizes(root.sizes, root.children.length);
    const avg = (sizes[dividerIndex] + sizes[dividerIndex + 1]) / 2;
    const nextSizes = [...sizes];
    nextSizes[dividerIndex] = avg;
    nextSizes[dividerIndex + 1] = avg;
    return {
      ...root,
      sizes: normalizeSizes(nextSizes, root.children.length),
    };
  }
  return {
    ...root,
    children: root.children.map((ch) => equalizeDockDivider(ch, splitId, dividerIndex)),
  };
}

/**
 * Docks `panelId` into `targetGroupId` at `zone` (`left`, `right`, `top`, `bottom`, `center`).
 * - `center`: stacks `panelId` as a tab inside `targetGroupId` and activates it.
 * - `left`/`right`/`top`/`bottom`: splits `targetGroupId` and places `panelId` in a new sibling pane.
 */
export function dockPanelToGroup(
  root: DockNode,
  panelId: string,
  targetGroupId: string,
  zone: DockDropZone
): DockNode {
  const sourceGroup = findTabsGroupContainingPanel(root, panelId);
  const targetGroup = findTabsGroupById(root, targetGroupId);
  if (!sourceGroup || !targetGroup) return root;

  // No-op if dropping the sole panel of a group back onto itself
  if (sourceGroup.id === targetGroup.id && sourceGroup.panelIds.length === 1) {
    return root;
  }

  // No-op if dropping onto center of the same group (just activate it)
  if (sourceGroup.id === targetGroup.id && zone === 'center') {
    return setActiveDockTab(root, targetGroupId, panelId);
  }

  // 1. Remove panel from its original location
  const withoutPanel = removePanelRaw(root, panelId);

  // 2. Insert into targetGroupId
  const insertInto = (node: DockNode): DockNode => {
    if (node.type === 'tabs') {
      if (node.id !== targetGroupId) return node;
      if (zone === 'center') {
        const nextIds = [...node.panelIds.filter((p) => p !== panelId), panelId];
        return {
          ...node,
          panelIds: nextIds,
          activePanelId: panelId,
        };
      }
      const newLeaf: DockTabsNode = createTabsNode(nextDockNodeId('tabs'), [panelId], panelId);
      const direction: DockDirection =
        zone === 'left' || zone === 'right' ? 'horizontal' : 'vertical';
      const first = zone === 'left' || zone === 'top';
      // Give the newly docked panel a sensible 35% share (or 50% if target was small)
      const sizes = first ? [0.35, 0.65] : [0.65, 0.35];
      return createSplitNode(
        nextDockNodeId('split'),
        direction,
        first ? [newLeaf, node] : [node, newLeaf],
        sizes
      );
    }
    return {
      ...node,
      children: node.children.map(insertInto),
    };
  };

  const inserted = insertInto(withoutPanel);
  return normalizeDockTree(inserted) ?? root;
}

/**
 * Validates and self-heals a persisted `DockNode` against `expectedPanelIds`.
 * Strips unknown/duplicate panel IDs, appends any missing panel IDs to the first tab group,
 * and falls back to `fallbackTree` if the stored object is malformed.
 */
export function sanitizeDockTree(
  raw: unknown,
  expectedPanelIds: string[],
  fallbackTree: DockNode
): DockNode {
  const expectedSet = new Set(expectedPanelIds);
  const seen = new Set<string>();

  const parseNode = (input: unknown): DockNode | null => {
    if (!input || typeof input !== 'object') return null;
    const obj = input as Record<string, unknown>;
    if (obj.type === 'tabs') {
      const rawIds = Array.isArray(obj.panelIds) ? obj.panelIds : [];
      const validIds: string[] = [];
      for (const pid of rawIds) {
        if (typeof pid === 'string' && expectedSet.has(pid) && !seen.has(pid)) {
          seen.add(pid);
          validIds.push(pid);
        }
      }
      if (validIds.length === 0) return null;
      const active =
        typeof obj.activePanelId === 'string' && validIds.includes(obj.activePanelId)
          ? obj.activePanelId
          : validIds[0];
      return {
        type: 'tabs',
        id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : nextDockNodeId('tabs'),
        panelIds: validIds,
        activePanelId: active,
      };
    }
    if (obj.type === 'split') {
      const dir = obj.direction === 'vertical' ? 'vertical' : 'horizontal';
      const rawChildren = Array.isArray(obj.children) ? obj.children : [];
      const rawSizes = Array.isArray(obj.sizes)
        ? obj.sizes.map((n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 1))
        : [];
      const children: DockNode[] = [];
      const sizes: number[] = [];
      for (let i = 0; i < rawChildren.length; i++) {
        const parsed = parseNode(rawChildren[i]);
        if (parsed) {
          children.push(parsed);
          sizes.push(rawSizes[i] ?? 1);
        }
      }
      if (children.length === 0) return null;
      if (children.length === 1) return children[0];
      return {
        type: 'split',
        id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : nextDockNodeId('split'),
        direction: dir,
        children,
        sizes: normalizeSizes(sizes, children.length),
      };
    }
    return null;
  };

  let parsed = parseNode(raw);
  if (!parsed) {
    return fallbackTree;
  }

  // Append any newly introduced expected panels that weren't in the stored layout
  const missing = expectedPanelIds.filter((pid) => !seen.has(pid));
  if (missing.length > 0) {
    const appendToFirstGroup = (node: DockNode): { node: DockNode; appended: boolean } => {
      if (node.type === 'tabs') {
        return {
          node: { ...node, panelIds: [...node.panelIds, ...missing] },
          appended: true,
        };
      }
      let appended = false;
      const nextChildren = node.children.map((ch) => {
        if (appended) return ch;
        const res = appendToFirstGroup(ch);
        if (res.appended) appended = true;
        return res.node;
      });
      return { node: { ...node, children: nextChildren }, appended };
    };
    parsed = appendToFirstGroup(parsed).node;
  }

  return normalizeDockTree(parsed) ?? fallbackTree;
}

/**
 * Classifies cursor offset inside a target group rectangle into one of 5 dock zones:
 * `left`, `right`, `top`, `bottom`, or `center` (tab stack).
 */
export function computeDropZoneFromPoint(
  relX: number,
  relY: number,
  width: number,
  height: number
): DockDropZone {
  if (width <= 0 || height <= 0) return 'center';
  const nx = Math.max(0, Math.min(1, relX / width));
  const ny = Math.max(0, Math.min(1, relY / height));
  const edge = 0.28;

  const distLeft = nx;
  const distRight = 1 - nx;
  const distTop = ny;
  const distBottom = 1 - ny;
  const minDist = Math.min(distLeft, distRight, distTop, distBottom);

  if (minDist > edge) return 'center';
  if (minDist === distLeft) return 'left';
  if (minDist === distRight) return 'right';
  if (minDist === distTop) return 'top';
  return 'bottom';
}
