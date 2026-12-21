import { describe, expect, it } from 'vitest';
import { repairLegacyTriggerOverrides } from '../save/legacyTriggerRepair';
import type { SceneDef } from '../schema/modSchema';

const scene = {
  id: '74',
  npcs: [{ eventIndex: 7, eventId: 'lua:383' }],
  chests: [],
  triggers: [
    { id: 't4', eventIndex: 4, eventId: 'lua:354' },
    { id: 't5', eventIndex: 5, eventId: 'lua:354' },
  ],
} as unknown as SceneDef;
const mod = { scenes: [scene] };

describe('repairLegacyTriggerOverrides (#1534 侠客岛 saves from before 2.0.7)', () => {
  it('re-bases a trigger enter counter that old engines counted up from -1', () => {
    // 4 of the 5 Add3EventNum(+1) calls happened: old engine stored enter = 3, should be 354 + 4.
    const ov = {
      '74:4': { interactiveEventId: 'lua:354', useItemEventId: '-1', enterEventId: 'lua:3' },
      '74:5': { interactiveEventId: 'lua:354', useItemEventId: '-1', enterEventId: 'lua:0' },
      '74:7': { interactiveEventId: 'lua:384', useItemEventId: '-1', enterEventId: '-1' },
    };
    const fixed = repairLegacyTriggerOverrides(mod, ov);
    expect(fixed['74:4']).toEqual({ interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:358' });
    expect(fixed['74:5'].enterEventId).toBe('lua:355');
    expect(fixed['74:7']).toBe(ov['74:7']);
  });

  it('leaves correct and explicitly modified overrides alone', () => {
    const ov = {
      '74:4': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:357' },
      '74:5': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: '-1' },
    };
    expect(repairLegacyTriggerOverrides(mod, ov)).toBe(ov);
    expect(repairLegacyTriggerOverrides(mod, undefined)).toEqual({});
  });
});
