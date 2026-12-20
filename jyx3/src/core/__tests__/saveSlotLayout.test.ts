import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const written: Array<{ slotId: string; label: string }> = [];
vi.mock('../../platform/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../platform/storage')>();
  return {
    ...actual,
    saveGameSlot: vi.fn(async (save: { slotId: string; label: string }) => {
      written.push({ slotId: save.slotId, label: save.label });
    }),
    listSaveSlots: vi.fn(async () => []),
  };
});

import { useGameStore } from '../../store/gameStore';
import {
  AUTOSAVE_SLOT_ID,
  formatSaveSlotTitle,
  formatSaveTime,
  getManualSaveSlotIds,
  listSaveSheetSlots,
  resolveAutosaveSlotId,
} from '../save/saveIsolation';
import { ModPackageSchema, type ModPackage } from '../schema/modSchema';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import type { GameSaveData } from '../schema/saveSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();
const save = (slotId: string, savedAt = '2026-12-17T01:00:00.000Z') =>
  ({ slotId, modId: 'm', savedAt }) as GameSaveData;

describe('MOD saveSlots layout helpers', () => {
  it('keeps the classic layout when saveSlots is omitted', () => {
    expect(getManualSaveSlotIds(undefined)).toEqual(['slot_1', 'slot_2', 'slot_3']);
    expect(resolveAutosaveSlotId(undefined)).toBe(AUTOSAVE_SLOT_ID);
    expect(listSaveSheetSlots(undefined, 'save', [save('autosave')])).toEqual(['slot_1', 'slot_2', 'slot_3']);
    // Autosave only appears when it exists, after the manual slots.
    expect(listSaveSheetSlots(undefined, 'load', [])).toEqual(['slot_1', 'slot_2', 'slot_3']);
    expect(listSaveSheetSlots(undefined, 'load', [save('autosave')])).toEqual([
      'slot_1',
      'slot_2',
      'slot_3',
      'autosave',
    ]);
  });

  it('single shared slot: manual and autosave both use slot_1, no other rows', () => {
    const layout = { manual: 1, autosave: 'shared' as const };
    expect(resolveAutosaveSlotId(layout)).toBe('slot_1');
    expect(listSaveSheetSlots(layout, 'save', [])).toEqual(['slot_1']);
    expect(listSaveSheetSlots(layout, 'load', [save('slot_1')])).toEqual(['slot_1']);
    // A save left over from the old layout stays loadable instead of vanishing.
    expect(listSaveSheetSlots(layout, 'load', [save('slot_1'), save('autosave')])).toEqual(['slot_1', 'autosave']);
  });

  it('5 manual slots + autosave listed 6th', () => {
    const layout = { manual: 5, autosave: 'separate' as const };
    expect(resolveAutosaveSlotId(layout)).toBe('autosave');
    expect(listSaveSheetSlots(layout, 'save', [])).toEqual(['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5']);
    const load = listSaveSheetSlots(layout, 'load', []);
    expect(load).toHaveLength(6);
    expect(load[5]).toBe('autosave');
    expect(formatSaveSlotTitle('slot_5')).toBe('存档五');
    expect(formatSaveSlotTitle('slot_6')).toBe('存档六');
  });

  it('validates the manifest option and round-trips it through the project format', () => {
    expect(ModPackageSchema.shape.saveSlots.safeParse({ manual: 0 }).success).toBe(false);
    expect(ModPackageSchema.shape.saveSlots.safeParse({ autosave: 'nope' }).success).toBe(false);
    const mod: ModPackage = ModPackageSchema.parse({
      ...structuredClone(TEST_MOD),
      saveSlots: { manual: 5, autosave: 'separate' },
    });
    const files = serializeModToProjectFiles(mod);
    expect(JSON.parse(files['mod.manifest.json']).saveSlots).toEqual({ manual: 5, autosave: 'separate' });
    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok && restored.mod.saveSlots).toEqual({ manual: 5, autosave: 'separate' });
  });

  it('formats save times and rejects invalid ones', () => {
    expect(formatSaveTime('2026-12-17T01:00:00.000Z')).toMatch(/2026/);
    expect(formatSaveTime('')).toBe('');
    expect(formatSaveTime('garbage')).toBe('');
  });
});

describe('saveToSlot honours saveSlots', () => {
  beforeEach(() => {
    written.length = 0;
  });
  afterEach(() => store().exitToStore());

  async function start(saveSlots?: ModPackage['saveSlots']) {
    const mod = structuredClone(TEST_MOD);
    for (const sc of mod.scenes) sc.triggers = [];
    if (saveSlots) mod.saveSlots = saveSlots;
    store().setActiveMod(mod);
    store().startNewGame();
    await vi.waitFor(() => expect(store().runtime).not.toBeNull());
  }

  it('default layout: autosave writes the autosave slot with its label', async () => {
    await start();
    await store().saveToSlot('autosave', '自动存档');
    expect(written).toEqual([{ slotId: 'autosave', label: '自动存档' }]);
  });

  it('shared layout: autosave overwrites slot_1 with the normal summary label', async () => {
    await start({ manual: 1, autosave: 'shared' });
    await store().saveToSlot('autosave', '自动存档');
    await store().saveToSlot('slot_1');
    expect(written.map((w) => w.slotId)).toEqual(['slot_1', 'slot_1']);
    expect(written[0].label).not.toBe('自动存档');
    expect(written[0].label).toContain('级');
  });
});
