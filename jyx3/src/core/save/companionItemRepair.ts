import { addInventoryItem } from '../presets/classicWuxia/roleLogic';
import type { InventoryEntry } from '../schema/saveSchema';

interface RepairableSave {
  party?: Array<{ characterId: string }>;
  inventory?: InventoryEntry[];
  flags?: Record<string, unknown>;
}

/**
 * Items a story gives to an absent companion (`npc_items_<id>`) are handed over when that companion
 * joins. Before 2.0.7 only the first join did so: someone who left and came back (虚竹 after 珍珑棋局,
 * with 七宝指环 and 天山六阳掌) kept them stuck in the save. Loading such a save hands them over to the
 * bag. Returns the same object when nothing is stuck.
 */
export function claimStuckCompanionItems<T extends RepairableSave>(save: T): T {
  const flags = { ...(save.flags ?? {}) };
  let inventory = save.inventory ?? [];
  let changed = false;
  for (const { characterId } of save.party ?? []) {
    const key = `npc_items_${characterId}`;
    const raw = flags[key];
    if (typeof raw !== 'string' || !raw) continue;
    delete flags[key];
    changed = true;
    try {
      for (const entry of JSON.parse(raw) as InventoryEntry[]) {
        inventory = addInventoryItem(inventory, String(entry.itemId), Number(entry.count) || 0);
      }
    } catch {
      // Malformed list: nothing to hand over.
    }
  }
  return changed ? { ...save, flags, inventory } : save;
}
