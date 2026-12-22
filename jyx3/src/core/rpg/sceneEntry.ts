import type { SceneDef } from '../schema/modSchema';

/** JYX2 entry conditions of a scene: 0 / -1 open, 1 not discovered yet, 2 needs a member with high 轻功. */
export const SCENE_ENTRY_QINGGONG = 75;

export type SceneEntryBlock = 'locked' | 'qinggong' | null;

export interface SceneEntryState {
  flags: Record<string, unknown>;
  party: Array<{ qinggong: number }>;
}

/**
 * Why the party can't enter `scene` through a portal, or `null` when it can. As in JYX2
 * (`GetSceneEntranceCondition`), the condition a story script recorded for the scene replaces the
 * portal's own one: 南贤 opens every place but sets 云鹤崖 / 摩天崖 to 2, "climb with 轻功 ≥ 75".
 */
export function sceneEntryBlock(
  scene: Pick<SceneDef, 'id' | 'isWorldMap'>,
  portalCondition: number | undefined,
  state: SceneEntryState
): SceneEntryBlock {
  if (state.flags.openall) return null;
  const recorded = state.flags[`SceneEntraceCondition_${scene.id}`];
  const condition = typeof recorded === 'number' ? recorded : portalCondition;
  if (condition === 1) return scene.isWorldMap ? null : 'locked';
  if (condition === 2 && !state.party.some((r) => r.qinggong >= SCENE_ENTRY_QINGGONG)) return 'qinggong';
  return null;
}
