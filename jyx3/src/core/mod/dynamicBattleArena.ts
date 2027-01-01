import type { BattleDef, ModPackage } from '../schema/modSchema';

export interface DynamicBattleArena {
  /** Display name taken from the matched battle / battle scene (empty when none matched). */
  name: string;
  sceneId: string;
  battleSceneGltfUrl?: string;
  battleSceneMetaUrl?: string;
  shadowOnlyNodePaths?: BattleDef['shadowOnlyNodePaths'];
  bgmId?: string;
  /** The matched battle pins its camera (`BattleDef.fixedCamera`). */
  fixedCamera?: boolean;
}

/**
 * Where a script-built battle (`tryBattleWithConfig`) is fought.
 *
 * - A GLB path (`assets/scenes/Arena.glb`, `/assets/...`) is the arena as-is, with its
 *   `.meta.json` beside it.
 * - A bare name (`Jyx2Battle_3`) matches a battle or battle scene of the MOD whose GLB has that
 *   file name; with no match the MOD's first battle is used.
 */
export function resolveDynamicBattleArena(
  mod: ModPackage,
  mapScene: string | undefined,
  currentSceneId: string,
  battleId?: string
): DynamicBattleArena {
  const idMatchedBattle =
    battleId != null && String(battleId).trim() !== ''
      ? mod.battles.find((b) => b.id === String(battleId))
      : undefined;
  const raw = (mapScene || idMatchedBattle?.battleSceneGltfUrl || '').trim();
  const directGlb = /\.glb$/i.test(raw) ? raw : undefined;
  const stem = directGlb ? (directGlb.split('/').pop() ?? '').replace(/\.glb$/i, '') : raw;
  const endsWithStem = (url: string | undefined) => Boolean(stem && url?.endsWith(`/${stem}.glb`));

  const matchedScene = stem ? mod.scenes.find((s) => s.isBattleScene && endsWithStem(s.sceneGltfUrl)) : undefined;
  const arenaDef =
    idMatchedBattle ??
    mod.battles.find((b) => {
      if (!stem) return false;
      if (endsWithStem(b.battleSceneGltfUrl)) return true;
      return endsWithStem(mod.scenes.find((s) => s.id === b.sceneId)?.sceneGltfUrl);
    }) ?? (directGlb ? undefined : mod.battles[0]);
  const linkedScene = matchedScene ?? (arenaDef ? mod.scenes.find((s) => s.id === arenaDef.sceneId) : undefined);

  return {
    name: arenaDef?.name ?? matchedScene?.name ?? '',
    sceneId: matchedScene?.id ?? (linkedScene?.isBattleScene ? linkedScene.id : currentSceneId),
    battleSceneGltfUrl:
      directGlb ?? arenaDef?.battleSceneGltfUrl ?? (matchedScene ? undefined : linkedScene?.sceneGltfUrl),
    battleSceneMetaUrl: directGlb
      ? directGlb.replace(/\.glb$/i, '.meta.json')
      : (arenaDef?.battleSceneMetaUrl ?? (matchedScene ? undefined : linkedScene?.sceneMetaUrl)),
    shadowOnlyNodePaths: directGlb
      ? undefined
      : (arenaDef?.shadowOnlyNodePaths ?? (matchedScene ? undefined : linkedScene?.shadowOnlyNodePaths)),
    bgmId: arenaDef?.bgmId,
    ...(arenaDef?.fixedCamera ? { fixedCamera: true } : {}),
  };
}
