import type { ModPackage } from '../schema/modSchema';

/** Unity hierarchy paths quote segments and escape non-ASCII names; this undoes both. */
export function normalizeLegacyUnityPath(path: string): string {
  return path
    .split('/')
    .map((segment) => {
      const unquoted =
        segment.length >= 2 && segment.startsWith('"') && segment.endsWith('"') ? segment.slice(1, -1) : segment;
      return unquoted.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    })
    .join('/');
}

export function matchesUnityNodePath(rawNodePath: string, normalizedTarget: string): boolean {
  const node = normalizeLegacyUnityPath(rawNodePath.replace(/^Level\//, ''));
  return (
    node === normalizedTarget ||
    node.endsWith('/' + normalizedTarget) ||
    node.startsWith(normalizedTarget + '/') ||
    node.includes('/' + normalizedTarget + '/')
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
  const target = normalizeLegacyUnityPath(objPath.replace(/^Level\//, ''));
  const prefix = `${sceneId}:`;
  const nextSceneObjectStates = { ...state.sceneObjectStates, [`${sceneId}:${objPath}`]: visible };
  const hidden = new Set(state.hiddenEntities);

  const resolveExplicitPathState = (rawNodePath: string): boolean | undefined => {
    const cleanPath = normalizeLegacyUnityPath(rawNodePath.replace(/^Level\//, ''));
    let resolved: boolean | undefined;
    for (const key of [`${prefix}${rawNodePath}`, `${prefix}${cleanPath}`, `${prefix}Level/${cleanPath}`]) {
      if (key in nextSceneObjectStates) resolved = nextSceneObjectStates[key];
    }
    if (resolved !== undefined) return resolved;
    for (const [fullKey, val] of Object.entries(nextSceneObjectStates)) {
      if (!fullKey.startsWith(prefix)) continue;
      const storedTarget = normalizeLegacyUnityPath(fullKey.slice(prefix.length).replace(/^Level\//, ''));
      if (matchesUnityNodePath(cleanPath, storedTarget)) {
        resolved = val;
      }
    }
    return resolved;
  };

  for (const npc of mod.scenes.find((s) => s.id === sceneId)?.npcs ?? []) {
    const paths = npc.targetNodePaths ?? [];
    const onNode = paths.some((p) => matchesUnityNodePath(p, target));
    if (!onNode) continue;
    if (paths.length <= 1) {
      hidden.delete(visible ? npc.id : `show:${npc.id}`);
      hidden.add(visible ? `show:${npc.id}` : npc.id);
    } else if (visible) {
      hidden.delete(npc.id);
    } else {
      const allPathsHidden = paths.every((p) => resolveExplicitPathState(p) === false);
      if (allPathsHidden) {
        hidden.delete(`show:${npc.id}`);
        hidden.add(npc.id);
      }
    }
  }
  return {
    hiddenEntities: Array.from(hidden),
    sceneObjectStates: nextSceneObjectStates,
  };
}
