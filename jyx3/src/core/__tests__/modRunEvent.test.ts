import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../store/gameStore';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();

function playMod(index: string, events: Record<string, string>): ModPackage {
  const mod = structuredClone(TEST_MOD);
  for (const sc of mod.scenes) sc.triggers = [];
  mod.startingPartyIds = ['lin_qingyu'];
  mod.scripts = { index, ...events };
  return mod;
}

async function start(mod: ModPackage) {
  store().setActiveMod(mod);
  store().startNewGame();
  await vi.waitFor(() => expect(store().modExtensionRuntime).not.toBeNull());
}

const LEAVE_EVENT = `
  import { defineEvent } from 'jyx3';
  export const run = defineEvent(async (ctx) => {
    ctx.setFlagInt('leaveRan', ctx.getFlagInt('leaveRan') + 1);
  });
`;

describe('sdk.ui.runEvent', () => {
  afterEach(() => store().exitToStore());

  it('runs a story event from a custom API (the API holds the event lock) and from outside', async () => {
    await start(
      playMod(
        `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('leave', async () => {
            const ok = await sdk.ui.runEvent('lua:951');
            sdk.state.setFlag('apiResult', ok ? 'yes' : 'no');
            return ok;
          });
          sdk.api.register('nested', async () => sdk.ui.runEvent(951));
        });
      `,
        { 'events/951': LEAVE_EVENT }
      )
    );
    expect(await store().invokeCustomLuaApi('leave', [])).toBe(true);
    expect(store().runtime!.flags.apiResult).toBe('yes');
    expect(Number(store().runtime!.flags.leaveRan)).toBe(1);
    // The API's own lock is released afterwards.
    expect(store().isEventRunning).toBe(false);

    expect(await store().invokeCustomLuaApi('nested', [])).toBe(true);
    expect(Number(store().runtime!.flags.leaveRan)).toBe(2);
  });

  it('refuses while a story event is running', async () => {
    await start(
      playMod(
        `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('fromStory', async () => sdk.ui.runEvent('lua:951'));
        });
      `,
        {
          'events/951': LEAVE_EVENT,
          'events/7': `
            import { defineEvent } from 'jyx3';
            export const run = defineEvent(async (ctx) => {
              const r = await ctx.callApi('fromStory');
              ctx.setFlag('inner', r ? 'ran' : 'refused');
            });
          `,
        }
      )
    );
    await store().runEventById('lua:7');
    expect(store().runtime!.flags.inner).toBe('refused');
    expect(store().runtime!.flags.leaveRan ?? 0).toBe(0);
  });
});

describe('bag pre-selection (ui.getBagTabs → selectItemId)', () => {
  it('prefers the player pick, then the MOD pre-selection, then the first entry', async () => {
    const { pickActiveBagEntry } = await import('../../ui/game/bagSelection');
    const list = [{ itemId: 'a' }, { itemId: 'b' }, { itemId: 'c' }];
    expect(pickActiveBagEntry(list, null, 'b')?.itemId).toBe('b');
    expect(pickActiveBagEntry(list, 'c', 'b')?.itemId).toBe('c');
    expect(pickActiveBagEntry(list, null, 'zz')?.itemId).toBe('a');
    // A stale pick (item filtered out) falls back to the first entry, not the pre-selection.
    expect(pickActiveBagEntry(list, 'gone', 'b')?.itemId).toBe('a');
    expect(pickActiveBagEntry([], null, 'b')).toBeNull();
  });
});

describe('sdk.state.getWorldBoat / setWorldBoat', () => {
  afterEach(() => store().exitToStore());

  it('merges a patch into the saved boat and resets it with null', async () => {
    await start(
      playMod(
        `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('boat', (mode) => {
            if (mode === 'set') sdk.state.setWorldBoat({ x: -100, y: 4.9, z: 109, onBoat: false });
            if (mode === 'board') sdk.state.setWorldBoat({ onBoat: true });
            if (mode === 'reset') sdk.state.setWorldBoat(null);
            return sdk.state.getWorldBoat();
          });
        });
      `,
        {}
      )
    );
    expect(await store().invokeCustomLuaApi('boat', ['get'])).toBeNull();
    expect(await store().invokeCustomLuaApi('boat', ['set'])).toEqual({
      x: -100, y: 4.9, z: 109, rotY: 0, onBoat: false, areaMask: 0,
    });
    expect(await store().invokeCustomLuaApi('boat', ['board'])).toMatchObject({ x: -100, onBoat: true });
    expect(store().runtime!.worldBoat).toMatchObject({ z: 109, onBoat: true });
    expect(await store().invokeCustomLuaApi('boat', ['reset'])).toBeNull();
    expect(store().runtime!.worldBoat).toBeUndefined();
  });
});
