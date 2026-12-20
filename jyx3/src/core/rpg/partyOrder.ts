import type { RoleInstance } from '../schema/saveSchema';

/**
 * The protagonist's entry in the party (`mod.protagonistId`), else the first member. A MOD may put
 * someone else first (`sdk.state.setPartyOrder`, party-select `reorderParty`), so the world-map
 * model, the HUD leader and story lookups of the protagonist use this instead of `party[0]`.
 */
export function getPartyLeader<T extends Pick<RoleInstance, 'characterId'>>(
  party: readonly T[] | null | undefined,
  protagonistId: string | null | undefined
): T | undefined {
  if (!party || party.length === 0) return undefined;
  const id = protagonistId == null ? '' : String(protagonistId);
  return (id ? party.find((r) => r.characterId === id) : undefined) ?? party[0];
}

/**
 * `ids` (in that order, unknown / repeated ids ignored) first, then the remaining members in their
 * current order. Same members, new order (V1 `ReSortTeam`).
 */
export function reorderParty<T extends Pick<RoleInstance, 'characterId'>>(party: readonly T[], ids: readonly unknown[]): T[] {
  const byId = new Map(party.map((r) => [r.characterId, r]));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = String(raw);
    const role = byId.get(id);
    if (!role || seen.has(id)) continue;
    seen.add(id);
    out.push(role);
  }
  for (const r of party) if (!seen.has(r.characterId)) out.push(r);
  return out;
}
