import { afterEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../store/gameStore';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();

afterEach(() => store().exitToStore());

describe('item owners follow equipment slots', () => {
  it('frees an item when its slot is cleared outside the inventory, and keeps the ones still held', () => {
    store().setActiveMod(structuredClone(TEST_MOD));
    store().startNewGame();
    const rt = store().runtime!;
    const id = rt.party[0].characterId;
    const holding = rt.party.map((r, i) => (i === 0 ? { ...r, weaponId: 'w1', xiulianItemId: 'm1' } : r));
    useGameStore.setState({ runtime: { ...rt, party: holding, itemOwners: { w1: id, m1: id, m2: 'not-in-party' } } });
    expect(store().runtime!.itemOwners).toEqual({ w1: id, m1: id, m2: 'not-in-party' });

    // What a finished manual or a MOD's own `updateRole` does: only the role changes.
    const now = store().runtime!;
    useGameStore.setState({
      runtime: { ...now, party: now.party.map((r, i) => (i === 0 ? { ...r, xiulianItemId: undefined } : r)) },
    });
    expect(store().runtime!.itemOwners).toEqual({ w1: id, m2: 'not-in-party' });
  });
});
