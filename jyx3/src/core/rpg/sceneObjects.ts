import type { ModPackage } from '../schema/modSchema';

/** Unity hierarchy paths quote segments, escape non-ASCII names, and may carry trailing slashes; undo all. */
export function normalizeLegacyUnityPath(path: string): string {
  return path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      const unquoted =
        segment.length >= 2 && segment.startsWith('"') && segment.endsWith('"') ? segment.slice(1, -1) : segment;
      return unquoted.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    })
    .join('/');
}

export function isSelfUnityNodePath(rawNodePath: string, normalizedTarget: string): boolean {
  const node = normalizeLegacyUnityPath(rawNodePath).replace(/^Level\//, '');
  const cleanTarget = normalizeLegacyUnityPath(normalizedTarget).replace(/^Level\//, '');
  if (!cleanTarget) return false;
  return node === cleanTarget || node.endsWith('/' + cleanTarget);
}

export function isAncestorUnityNodePath(rawNodePath: string, normalizedTarget: string): boolean {
  const node = normalizeLegacyUnityPath(rawNodePath).replace(/^Level\//, '');
  const cleanTarget = normalizeLegacyUnityPath(normalizedTarget).replace(/^Level\//, '');
  if (!cleanTarget) return false;
  return node.startsWith(cleanTarget + '/') || node.includes('/' + cleanTarget + '/');
}

export function matchesUnityNodePath(rawNodePath: string, normalizedTarget: string): boolean {
  return (
    isSelfUnityNodePath(rawNodePath, normalizedTarget) ||
    isAncestorUnityNodePath(rawNodePath, normalizedTarget)
  );
}

export interface SceneObjectVisibility {
  hiddenEntities: string[];
  sceneObjectStates: Record<string, boolean>;
}

/** Shows or hides one scene object (jyx2 `ReplaceSceneObject`) and the NPCs that live on that node. */
export function setSceneObjectVisible(
  mod: Pick<ModPackage, 'scenes'>,
  state: SceneObjectVisibility,
  sceneId: string,
  objPath: string,
  visible: boolean
): SceneObjectVisibility {
  const cleanObjPath = normalizeLegacyUnityPath(objPath);
  const target = cleanObjPath.replace(/^Level\//, '');
  const prefix = `${sceneId}:`;
  const nextSceneObjectStates: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(state.sceneObjectStates)) {
    if (k.startsWith(prefix)) {
      const existingCanon = normalizeLegacyUnityPath(k.slice(prefix.length)).replace(/^Level\//, '');
      if (existingCanon === target) continue;
    }
    nextSceneObjectStates[k] = v;
  }
  nextSceneObjectStates[`${sceneId}:${cleanObjPath || objPath}`] = visible;
  const hidden = new Set(state.hiddenEntities);

  const resolveSelfPathState = (rawNodePath: string): boolean | undefined => {
    const cleanPath = normalizeLegacyUnityPath(rawNodePath.replace(/^Level\//, ''));
    let resolved: boolean | undefined;
    for (const key of [`${prefix}${rawNodePath}`, `${prefix}${cleanPath}`, `${prefix}Level/${cleanPath}`]) {
      if (key in nextSceneObjectStates) resolved = nextSceneObjectStates[key];
    }
    if (resolved !== undefined) return resolved;
    for (const [fullKey, val] of Object.entries(nextSceneObjectStates)) {
      if (!fullKey.startsWith(prefix)) continue;
      const storedTarget = normalizeLegacyUnityPath(fullKey.slice(prefix.length).replace(/^Level\//, ''));
      if (isSelfUnityNodePath(cleanPath, storedTarget)) {
        resolved = val;
      }
    }
    return resolved;
  };

  const resolveUnityHierarchyState = (rawNodePath: string): boolean | undefined => {
    const cleanPath = normalizeLegacyUnityPath(rawNodePath.replace(/^Level\//, ''));
    for (const [fullKey, val] of Object.entries(nextSceneObjectStates)) {
      if (!fullKey.startsWith(prefix) || val !== false) continue;
      const storedTarget = normalizeLegacyUnityPath(fullKey.slice(prefix.length).replace(/^Level\//, ''));
      if (isAncestorUnityNodePath(cleanPath, storedTarget)) {
        return false;
      }
    }
    return resolveSelfPathState(rawNodePath);
  };

  const scene = mod.scenes.find((s) => s.id === sceneId);
  const hiddenSelfPaths = (scene?.hiddenSelfNodePaths ?? []).map((h) =>
    normalizeLegacyUnityPath(h.replace(/^Level\//, ''))
  );
  const isBlockedByHiddenSelfUnderTarget = (rawNodePath: string): boolean => {
    const cleanPath = normalizeLegacyUnityPath(rawNodePath.replace(/^Level\//, ''));
    return hiddenSelfPaths.some(
      (h) =>
        isAncestorUnityNodePath(h, target) &&
        matchesUnityNodePath(cleanPath, h) &&
        resolveSelfPathState(h) !== true
    );
  };
  const parentDefaultVisible = (scene?.npcs ?? []).some(
    (other) =>
      !other.hiddenByDefault &&
      (other.targetNodePaths ?? []).some((op) => isAncestorUnityNodePath(op, target))
  );

  for (const npc of scene?.npcs ?? []) {
    const paths = npc.targetNodePaths ?? [];
    const isSelf = paths.some((p) => isSelfUnityNodePath(p, target));
    const isAncestor = !isSelf && paths.some((p) => isAncestorUnityNodePath(p, target));
    if (!isSelf && !isAncestor) continue;
    if (isSelf) {
      if (paths.length <= 1) {
        hidden.delete(visible ? npc.id : `show:${npc.id}`);
        hidden.add(visible ? `show:${npc.id}` : npc.id);
      } else if (visible) {
        hidden.delete(npc.id);
      } else {
        const allPathsHidden = paths.every((p) => resolveUnityHierarchyState(p) === false);
        if (allPathsHidden) {
          hidden.delete(`show:${npc.id}`);
          hidden.add(npc.id);
        }
      }
    } else if (isAncestor) {
      if (!visible) {
        const allPathsHidden = paths.every((p) => resolveUnityHierarchyState(p) === false);
        if (allPathsHidden) {
          hidden.delete(`show:${npc.id}`);
          hidden.add(npc.id);
        }
      } else {
        const anyEligiblePath = paths.some((p) => {
          if (resolveUnityHierarchyState(p) === false) return false;
          if (resolveSelfPathState(p) === true) return true;
          if (isBlockedByHiddenSelfUnderTarget(p)) return false;
          if (!npc.hiddenByDefault) return true;
          return !parentDefaultVisible;
        });
        if (anyEligiblePath) {
          hidden.delete(npc.id);
          if (npc.hiddenByDefault || paths.some((p) => resolveSelfPathState(p) === true)) {
            hidden.add(`show:${npc.id}`);
          }
        }
      }
    }
  }
  return {
    hiddenEntities: Array.from(hidden),
    sceneObjectStates: nextSceneObjectStates,
  };
}

export interface HiddenNpcEventCheck {
  npcId: string;
  /** Resolved `sceneObjectStates` for `npc.targetNodePaths` (`undefined` when no ReplaceSceneObject touched them). */
  sceneStateVal: boolean | undefined;
  hiddenEntities: ReadonlySet<string>;
  override?: {
    interactiveEventId?: string;
    useItemEventId?: string;
    enterEventId?: string;
    visible?: boolean;
  };
  isValidEventId: (id?: string) => boolean;
}

/**
 * Determines whether a hidden NPC/object event trigger should stay usable when its visual target
 * node was hidden via `ReplaceSceneObject` (`setSceneObjectVisible`) and a story assigned it a
 * valid event override (`ModifyEvent`). Pure entity-level hiding (`setEntityVisible`, where
 * `sceneStateVal` stays `undefined`) still suppresses interaction.
 */
export function isHiddenNpcEventOverrideActive(params: HiddenNpcEventCheck): boolean {
  const { npcId, sceneStateVal, hiddenEntities, override, isValidEventId } = params;
  const entityExplicitlyHidden = sceneStateVal === undefined && hiddenEntities.has(npcId);
  if (!override || override.visible === false || entityExplicitlyHidden) return false;
  return [override.interactiveEventId, override.useItemEventId, override.enterEventId].some((id) =>
    isValidEventId(id)
  );
}
