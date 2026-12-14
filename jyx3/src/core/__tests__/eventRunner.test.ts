import { describe, expect, it } from 'vitest';
import { SAMPLE_MOD } from '../../data/sampleMod';
import { runEventGraph, type EventRuntimeBridge } from '../events/eventRunner';

function createMockBridge(opts: { yesNo?: boolean; choice?: number; battleOutcome?: 'victory' | 'defeat' } = {}) {
  const flags: Record<string, boolean | number | string> = {};
  const items: Record<string, number> = {};
  const team = new Set<string>(['protagonist']);
  const talks: string[] = [];
  let endingTitle = '';

  const bridge: EventRuntimeBridge = {
    talk: async (_sid, _sname, txt) => {
      talks.push(txt);
    },
    choice: async () => opts.choice ?? 0,
    askYesNo: async () => opts.yesNo ?? true,
    showMessage: async (msg) => {
      talks.push(msg);
    },
    startBattle: async () => opts.battleOutcome ?? 'victory',
    addItem: (id, c) => {
      items[id] = (items[id] ?? 0) + c;
    },
    removeItem: (id, c) => {
      if ((items[id] ?? 0) < c) return false;
      items[id] -= c;
      return true;
    },
    hasItem: (id, c) => (items[id] ?? 0) >= c,
    joinTeam: (id) => {
      team.add(id);
    },
    leaveTeam: (id) => {
      team.delete(id);
    },
    isInTeam: (id) => team.has(id),
    modifyStat: () => {},
    setFlag: (k, v) => {
      flags[k] = v;
    },
    getFlag: (k) => flags[k],
    rest: async () => {},
    openShop: async () => {},
    teleport: async () => {},
    setEntityVisible: () => {},
    playAudio: () => {},
    endGame: async (title) => {
      endingTitle = title;
    },
  };

  return { bridge, flags, items, team, talks, getEnding: () => endingTitle };
}

describe('eventRunner', () => {
  it('runs elder event and grants azure_token on first talk', async () => {
    const graph = SAMPLE_MOD.events.find((e) => e.id === 'ev_village_elder')!;
    const mock = createMockBridge({ yesNo: true });
    const report = await runEventGraph(graph, mock.bridge);
    expect(report.completed).toBe(true);
    expect(mock.items['azure_token']).toBe(1);
    expect(mock.flags['got_azure_token']).toBe(true);
  });

  it('branches cleanly to good ending after final boss victory', async () => {
    const graph = SAMPLE_MOD.events.find((e) => e.id === 'ev_final_confrontation')!;
    const mock = createMockBridge({ battleOutcome: 'victory', choice: 0 });
    const report = await runEventGraph(graph, mock.bridge);
    expect(report.completed).toBe(true);
    expect(mock.getEnding()).toContain('一代宗师');
  });

  it('aborts safely if an edited event graph contains an infinite loop', async () => {
    const loopGraph = {
      id: 'loop_test',
      name: 'Loop',
      description: '',
      nodes: [
        { id: 'a', type: 'start' as const, position: { x: 0, y: 0 }, data: {}, next: 'b', outputs: {} },
        { id: 'b', type: 'setFlag' as const, position: { x: 100, y: 0 }, data: { key: 'x', value: 1 }, next: 'a', outputs: {} },
      ],
    };
    const mock = createMockBridge();
    const report = await runEventGraph(loopGraph, mock.bridge);
    expect(report.completed).toBe(false);
    expect(report.abortReason).toBeTruthy();
  });
});
