import type { GameSaveData } from '../schema/saveSchema';
import { overridable } from '../runtime/engineOverrides';

/**
 * Save data passes through these right before it is written and right after it is read, so
 * engine-level MODs can add, migrate or strip fields (`save.transformForWrite` /
 * `save.transformOnLoad`). The defaults return the save unchanged.
 */
export const transformSaveForWrite = overridable('save.transformForWrite', (save: GameSaveData): GameSaveData => save);
export const transformSaveOnLoad = overridable('save.transformOnLoad', (save: GameSaveData): GameSaveData => save);

/**
 * Applies a transform but keeps save isolation intact: the result must still be an object
 * belonging to the same MOD and slot, otherwise the original save is used.
 */
export function applySaveTransform(
  transform: (save: GameSaveData) => GameSaveData,
  save: GameSaveData
): GameSaveData {
  const out = transform(save);
  if (!out || typeof out !== 'object' || out.modId !== save.modId || out.slotId !== save.slotId) {
    return save;
  }
  return out;
}
