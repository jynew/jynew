import { describe, expect, it } from 'vitest';
import { sceneEntryBlock } from '../rpg/sceneEntry';
import { claimStuckCompanionItems } from '../save/companionItemRepair';

const cliff = { id: '38', isWorldMap: false };
const key = 'SceneEntraceCondition_38';
const weak = [{ qinggong: 74 }];
const strong = [{ qinggong: 30 }, { qinggong: 75 }];

describe('scene entry conditions', () => {
  it('uses the recorded condition instead of the portal one', () => {
    expect(sceneEntryBlock(cliff, 1, { flags: {}, party: strong })).toBe('locked');
    expect(sceneEntryBlock(cliff, 1, { flags: { [key]: 2 }, party: weak })).toBe('qinggong');
    expect(sceneEntryBlock(cliff, 1, { flags: { [key]: 2 }, party: strong })).toBeNull();
    expect(sceneEntryBlock(cliff, 1, { flags: { [key]: 0 }, party: weak })).toBeNull();
    expect(sceneEntryBlock(cliff, 0, { flags: { [key]: 1 }, party: strong })).toBe('locked');
  });

  it('falls back to the portal condition and honours openall', () => {
    expect(sceneEntryBlock(cliff, undefined, { flags: {}, party: weak })).toBeNull();
    expect(sceneEntryBlock(cliff, 2, { flags: {}, party: weak })).toBe('qinggong');
    expect(sceneEntryBlock(cliff, 1, { flags: { openall: true }, party: weak })).toBeNull();
  });
});

describe('claimStuckCompanionItems', () => {
  const given = JSON.stringify([
    { itemId: '128', count: 1 },
    { itemId: '56', count: 1 },
  ]);

  it('hands stuck items over once, only for members in the party', () => {
    const save = {
      party: [{ characterId: '0' }, { characterId: '49' }],
      inventory: [{ itemId: '56', count: 1 }],
      flags: { npc_items_49: given, npc_items_58: given, joined_items_49: true },
    };
    const fixed = claimStuckCompanionItems(save);
    expect(fixed.inventory).toEqual([
      { itemId: '56', count: 2 },
      { itemId: '128', count: 1 },
    ]);
    expect(fixed.flags).toEqual({ npc_items_58: given, joined_items_49: true });
    expect(claimStuckCompanionItems(fixed)).toBe(fixed);
  });
});
