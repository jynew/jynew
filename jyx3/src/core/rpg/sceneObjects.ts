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
  const hidden = new Set(state.hiddenEntities);
  for (const npc of mod.scenes.find((s) => s.id === sceneId)?.npcs ?? []) {
    const onNode = npc.targetNodePaths?.some((p) => {
      const node = normalizeLegacyUnityPath(p.replace(/^Level\//, ''));
      return (
        node === target ||
        node.endsWith('/' + target) ||
        node.startsWith(target + '/') ||
        node.includes('/' + target + '/')
      );
    });
    if (!onNode) continue;
    hidden.delete(visible ? npc.id : `show:${npc.id}`);
    hidden.add(visible ? `show:${npc.id}` : npc.id);
  }
  return {
    hiddenEntities: Array.from(hidden),
    sceneObjectStates: { ...state.sceneObjectStates, [`${sceneId}:${objPath}`]: visible },
  };
}
