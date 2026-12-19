/**
 * The bag's highlighted entry: the player's pick when listed; with no pick yet, the MOD's
 * pre-selection (`ui.getBagTabs` → `selectItemId`) when listed; otherwise the first entry.
 */
export function pickActiveBagEntry<T extends { itemId: string }>(
  entries: readonly T[],
  selectedItemId: string | null,
  modSelectItemId?: string | null
): T | null {
  const picked = selectedItemId != null ? entries.find((e) => e.itemId === selectedItemId) : undefined;
  if (picked) return picked;
  if (selectedItemId == null && modSelectItemId) {
    const pre = entries.find((e) => e.itemId === modSelectItemId);
    if (pre) return pre;
  }
  return entries[0] ?? null;
}
