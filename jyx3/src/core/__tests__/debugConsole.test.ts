import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../store/gameStore';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();
const leader = () => store().runtime!.party[0];

afterEach(() => {
  void store().runDebugCommand('whosyourdad 0');
  store().exitToStore();
});

function startWith(mod: ModPackage = structuredClone(TEST_MOD)) {
  store().setActiveMod(mod);
  store().startNewGame();
}

describe('debug console built-ins (JYX2 Jyx2Console)', () => {
  it('adds items by id or name and silver', async () => {
    startWith();
    const item = store().activeMod.items[0];
    await store().runDebugCommand(`item ${item.id} 3`);
    expect(store().runtime!.inventory.find((i) => i.itemId === item.id)?.count ?? 0).toBeGreaterThanOrEqual(3);
    const before = store().runtime!.silver;
    await store().runDebugCommand('silver 250');
    expect(store().runtime!.silver).toBe(before + 250);
  });

  it('sets attributes (attr / set_attack) and levels up through the normal level-up path', async () => {
    startWith();
    await store().runDebugCommand('attr attack 77');
    expect(leader().attack).toBe(77);
    await store().runDebugCommand('set_attack 66');
    expect(leader().attack).toBe(66);
    await store().runDebugCommand('attr 轻功 55');
    expect(leader().qinggong).toBe(55);
    const lv = leader().level;
    await store().runDebugCommand('levelup 2');
    expect(leader().level).toBe(lv + 2);
    expect(store().runtime!.allRoles[leader().characterId].level).toBe(lv + 2);
  });

  it('heals the party and reports unknown commands', async () => {
    startWith();
    const rt = store().runtime!;
    useGameStore.setState({ runtime: { ...rt, party: rt.party.map((r) => ({ ...r, hp: 1, poison: 30 })) } });
    await store().runDebugCommand('heal');
    expect(leader().hp).toBe(leader().maxHp);
    expect(leader().poison).toBe(0);
    await store().runDebugCommand('nosuchcmd');
    expect(store().toasts.at(-1)?.text).toContain('nosuchcmd');
  });

  it('lets a MOD gate the console with console.canOpen', async () => {
    const mod = structuredClone(TEST_MOD);
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('console.canOpen', (ctx) => ctx.source === 'menu' ? { allow: false, reason: 'no' } : false);
        });
      `,
    };
    startWith(mod);
    expect(store().checkCanOpenConsole('menu')).toEqual({ allow: true });
    await vi.waitFor(() => expect(store().modExtensionRuntime).not.toBeNull());
    expect(store().checkCanOpenConsole('menu')).toEqual({ allow: false, reason: 'no' });
    expect(store().checkCanOpenConsole('hotkey')).toEqual({ allow: false });
  });
});
