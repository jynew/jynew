import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../store/gameStore';
import type { ModPackage } from '../schema/modSchema';
import { createRoleInstance } from '../rpg/roleLogic';
import { getPartyLeader, reorderParty } from '../rpg/partyOrder';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();

afterEach(() => {
  store().exitToStore();
  vi.unstubAllGlobals();
});

describe('party order helpers', () => {
  const party = [{ characterId: 'a' }, { characterId: 'b' }, { characterId: 'c' }, { characterId: 'd' }];
  it('reorders picked ids first, the rest in their old order (V1 ReSortTeam)', () => {
    expect(reorderParty(party, ['c', 'x', 'a', 'c']).map((r) => r.characterId)).toEqual(['c', 'a', 'b', 'd']);
    expect(reorderParty(party, []).map((r) => r.characterId)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('finds the protagonist wherever it stands', () => {
    expect(getPartyLeader(party, 'c')?.characterId).toBe('c');
    expect(getPartyLeader(party, 'zz')?.characterId).toBe('a');
    expect(getPartyLeader([], 'a')).toBeUndefined();
  });
});

function modWithScript(index: string): ModPackage {
  const mod = structuredClone(TEST_MOD);
  mod.scripts = { index };
  const battle = mod.battles[0];
  battle.autoTeamMates = [];
  battle.teamMates = [];
  delete battle.battleSceneGltfUrl;
  battle.maxPartySize = 4;
  return mod;
}

describe('battle party select (leaderOptional / keepSelectionOrder / reorderParty)', () => {
  it('lets the player leave the protagonist out and keeps the picked order', async () => {
    const mod = modWithScript(`
      import { defineMod } from 'jyx3';
      export default defineMod((sdk) => {
        sdk.hook('battle.getPartySelectConfig', (ctx, next) => ({
          ...next(ctx), leaderOptional: true, minSelected: 1, keepSelectionOrder: true, reorderParty: true,
        }));
        sdk.hook('battle.onPartySelected', (ctx, next) => {
          sdk.state.setFlag('picked', ctx.selected.map((r) => r.characterId).join(','));
          return next(ctx);
        });
      });
    `);
    store().setActiveMod(mod);
    store().startNewGame();
    await vi.waitFor(() => expect(store().modExtensionRuntime).not.toBeNull());
    const others = mod.characters.filter((c) => c.id !== mod.protagonistId).slice(0, 3);
    const rt = store().runtime!;
    useGameStore.setState({ runtime: { ...rt, party: [...rt.party, ...others.map((c) => createRoleInstance(c))] } });
    const [b, c, d] = others.map((x) => x.id);

    vi.stubGlobal('window', globalThis); // the select screen only opens in a browser
    void store().runDebugCommand(`battle ${mod.battles[0].id}`);
    await vi.waitFor(() => expect(store().pendingBattleSelect).not.toBeNull());
    expect(store().pendingBattleSelect!.requiredIds).toEqual([]);
    expect(store().pendingBattleSelect!.config?.minSelected).toBe(1);

    store().resolveBattlePartySelect([d, b]);
    await vi.waitFor(() => expect(store().battle).not.toBeNull());
    expect(store().runtime!.flags.picked).toBe(`${d},${b}`);
    const players = store().battle!.units.filter((u) => u.team === 'player').map((u) => u.role.characterId);
    expect(players).toEqual([d, b]);
    // Party reordered: picked first in pick order, the protagonist no longer first.
    expect(store().runtime!.party.map((r) => r.characterId)).toEqual([d, b, mod.protagonistId, c]);
    expect(getPartyLeader(store().runtime!.party, mod.protagonistId)?.characterId).toBe(mod.protagonistId);
  });

  it('keeps the protagonist required without the flag', async () => {
    const mod = modWithScript(`import { defineMod } from 'jyx3'; export default defineMod(() => {});`);
    store().setActiveMod(mod);
    store().startNewGame();
    await vi.waitFor(() => expect(store().runtime).not.toBeNull());
    const other = mod.characters.find((c) => c.id !== mod.protagonistId)!;
    const rt = store().runtime!;
    useGameStore.setState({ runtime: { ...rt, party: [createRoleInstance(other), ...rt.party] } });
    vi.stubGlobal('window', globalThis); // the select screen only opens in a browser
    void store().runDebugCommand(`battle ${mod.battles[0].id}`);
    await vi.waitFor(() => expect(store().pendingBattleSelect).not.toBeNull());
    // The protagonist is the leader even when another member stands first.
    expect(store().pendingBattleSelect!.requiredIds).toEqual([mod.protagonistId]);
    store().resolveBattlePartySelect(null);
  });
});
