import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../store/gameStore';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();

afterEach(() => {
  store().exitToStore();
});

function modWithScript(index: string): ModPackage {
  const mod = structuredClone(TEST_MOD);
  mod.scripts = { index };
  const battle = mod.battles[0];
  battle.enemies = [battle.enemies[0], { ...battle.enemies[0] }];
  battle.autoTeamMates = [];
  return mod;
}

async function startBattle(mod: ModPackage) {
  store().setActiveMod(mod);
  store().startNewGame();
  await vi.waitFor(() => expect(store().modExtensionRuntime).not.toBeNull());
  void store().runDebugCommand(`battle ${mod.battles[0].id}`);
  await vi.waitFor(() => expect(store().battle).not.toBeNull());
  if (!store().autoBattle) store().toggleAutoBattle();
}

describe('battle end hooks', () => {
  it('lets a MOD end a fight early (surrender) and settle any outcome', async () => {
    const mod = modWithScript(`
      import { defineMod } from 'jyx3';
      export default defineMod((sdk) => {
        // Surrender as soon as anyone has acted: the fight is over while both sides still stand.
        sdk.hook('battle.checkStatus', (ctx, next) => {
          const status = next(ctx);
          return status === 'ongoing' && ctx.state.units.some((u) => u.hasActed) ? 'defeat' : status;
        });
        sdk.hook('battle.onBattleEnd', (ctx) => ({
          silverGain: 50,
          inventory: [...ctx.inventory, { itemId: '${TEST_MOD.items[0].id}', count: 2 }],
          party: ctx.party.map((r) => ({ ...r, exp: r.exp + 7 })),
          logs: ['outcome:' + ctx.outcome, 'alive:' + ctx.state.units.filter((u) => u.alive).length],
        }));
      });
    `);
    await startBattle(mod);
    const silverBefore = store().runtime!.silver;
    const expBefore = store().runtime!.party[0].exp;
    const countBefore =
      store().runtime!.inventory.find((e) => e.itemId === TEST_MOD.items[0].id)?.count ?? 0;

    await vi.waitFor(() => expect(store().battleResultSummary).not.toBeNull(), { timeout: 5000 });
    const summary = store().battleResultSummary!;
    expect(summary.outcome).toBe('defeat');
    expect(summary.lines[0]).toBe('outcome:defeat');
    expect(Number(summary.lines[1].split(':')[1])).toBeGreaterThan(2);
    const rt = store().runtime!;
    expect(rt.silver).toBe(silverBefore + 50);
    expect(rt.party[0].exp).toBe(expBefore + 7);
    expect(rt.inventory.find((e) => e.itemId === TEST_MOD.items[0].id)?.count).toBe(countBefore + 2);
  });
});
