import { afterEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../store/gameStore';
import { parseStoryConsoleCall } from '../runtime/storyConsole';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();
const leader = () => store().runtime!.party[0];

function start(rules?: (typeof TEST_MOD)['rules']) {
  store().setActiveMod({ ...structuredClone(TEST_MOD), ...(rules ? { rules } : {}) });
  store().startNewGame();
  // The fixture opens with a story; instructions wait until none is running.
  useGameStore.setState({ isEventRunning: false, isEventBlockingInput: false, dialogue: null });
}

afterEach(async () => {
  await store().runDebugCommand('quickbattle 0');
  store().exitToStore();
});

describe('classic story instructions in the console', () => {
  it('parses both call styles, full-width punctuation and quoted commas', () => {
    expect(parseStoryConsoleCall('AddItem(10, 1)')).toEqual({ name: 'AddItem', args: [10, 1] });
    expect(parseStoryConsoleCall('Join 36')).toEqual({ name: 'Join', args: [36] });
    expect(parseStoryConsoleCall('jyx2_ReplaceSceneObject（“”，“NPC/a,b”，0）;')).toEqual({
      name: 'jyx2_ReplaceSceneObject',
      args: ['', 'NPC/a,b', 0],
    });
    expect(parseStoryConsoleCall('AddItem("10, 1)')).toBeNull();
    expect(parseStoryConsoleCall('1 + 1')).toBeNull();
  });

  it('runs an instruction whatever its case, and rejects unknown names', async () => {
    start();
    const count = () => store().runtime!.inventory.find((i) => i.itemId === '10')?.count ?? 0;
    const before = count();
    await store().runDebugCommand('additem(10, 2)');
    expect(count()).toBe(before + 2);
    await store().runDebugCommand('constructor(1)');
    expect(store().toasts.at(-1)?.text).toContain('constructor');
  });

  it("clamps story attribute changes to the MOD's own caps", async () => {
    start({ attrCaps: { qinggong: 500 } } as (typeof TEST_MOD)['rules']);
    await store().runDebugCommand(`AddSpeed("${leader().characterId}", 300)`);
    expect(leader().qinggong).toBeGreaterThan(300);
    await store().runDebugCommand(`AddSpeed("${leader().characterId}", 900)`);
    expect(leader().qinggong).toBe(500);
  });

  it('toggles 左右互搏 on the leader', async () => {
    start();
    await store().runDebugCommand('zuoyouhubo 1');
    expect(leader().zuoyouhubo).toBe(true);
    await store().runDebugCommand('zuoyouhubo 0');
    expect(leader().zuoyouhubo).toBe(false);
  });

  it('transportwei moves 韦小宝 to another inn once he has been talked to', async () => {
    const mod = structuredClone(TEST_MOD);
    const inn = (id: string, eventId: string | undefined, hiddenByDefault: boolean) => {
      const scene = structuredClone(TEST_MOD.scenes[0]);
      const npc = { ...structuredClone(scene.npcs[0]), id: `wei_${id}`, eventIndex: 7, eventId, hiddenByDefault };
      return { ...scene, id, name: `客栈${id}`, npcs: [{ ...npc, targetNodePaths: ['Level/Dynamic/韦小宝'] }] };
    };
    mod.scenes.push(inn('1', 'lua:937', false), inn('3', undefined, true));
    store().setActiveMod(mod);
    store().startNewGame();
    const rt = () => store().runtime!;
    useGameStore.setState({ runtime: { ...rt(), sceneId: '1' }, isEventRunning: false, dialogue: null });

    await store().runDebugCommand('transportwei');
    expect(rt().sceneObjectStates['3:Dynamic/韦小宝']).toBeUndefined();

    useGameStore.setState({
      runtime: { ...rt(), eventOverrides: { ...rt().eventOverrides, '1:7': { interactiveEventId: 'lua:938' } } },
    });
    await store().runDebugCommand('transportwei');
    expect(rt().sceneObjectStates).toMatchObject({ '1:Dynamic/韦小宝': false, '3:Dynamic/韦小宝': true });
    expect(rt().eventOverrides['1:7'].interactiveEventId).toBe('-1');
    expect(rt().eventOverrides['3:7'].interactiveEventId).toBe('lua:938');
  });
});
