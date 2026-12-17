import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { TEST_MOD } from '../../core/__tests__/fixtures/testModFixture';
import { useGameStore } from '../../store/gameStore';
import { CharacterController } from '../character/CharacterController';

describe('First-Entry Trigger & Held-Key Preservation', () => {
  beforeEach(() => {
    useGameStore.getState().exitToTitle();
  });

  it('preserves physically held WASD keys across transient stopMovement(true) while clearing click waypoints', () => {
    const worldGroup = new THREE.Group();
    const ctrl = new CharacterController(worldGroup);

    ctrl.onKeyChange('s', true);
    ctrl.navigateTo(new THREE.Vector3(0, 0, 15), true);
    ctrl.stopMovement(true);

    const axes = ctrl.getMoveAxes();
    expect(axes.z).toBeGreaterThan(0);

    ctrl.onKeyChange('s', false);
    expect(ctrl.getMoveAxes().z).toBe(0);
  });

  it('does not block player input when walking into a no-op Lua enter trigger (e.g. 70_xiaoxiamiju lua:1018)', async () => {
    const mod = structuredClone(TEST_MOD);
    const scene = mod.scenes[0];
    scene.triggers.push({
      id: 'trig_noop_leave',
      name: '触发12',
      position: { x: 0, y: 0, z: 14 },
      radius: 3.9,
      eventId: 'lua:1018_test',
      eventIndex: 12,
      once: false,
      autoTrigger: true,
    });
    mod.scripts = {
      ...(mod.scripts ?? {}),
      'events/1018_test': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) {\n  if (!ctx.checkBookAndRepute()) return;\n  await ctx.talk(0, 'should not run', 'talkname0', 1);\n}\n`,
    };

    const store = useGameStore.getState();
    store.setActiveMod(mod);
    store.startNewGame(undefined, false, scene.id);

    const observedBlockingDuringRun: boolean[] = [];
    const unsub = useGameStore.subscribe((s) => {
      if (s.isEventBlockingInput) observedBlockingDuringRun.push(true);
    });
    try {
      await useGameStore.getState().triggerSceneEventById('trig_noop_leave');
    } finally {
      unsub();
    }

    expect(observedBlockingDuringRun).toEqual([]);
    expect(useGameStore.getState().isEventRunning).toBe(false);
    expect(useGameStore.getState().isEventBlockingInput).toBe(false);
  });

  it('blocks input once a walk-in trigger actually starts a dialogue and clears it afterwards', async () => {
    const mod = structuredClone(TEST_MOD);
    const scene = mod.scenes[0];
    scene.triggers.push({
      id: 'trig_story',
      name: '剧情触发',
      position: { x: 0, y: 0, z: 6 },
      radius: 3.0,
      eventId: 'lua:story_test',
      eventIndex: 1,
      once: true,
      autoTrigger: true,
    });
    mod.scripts = {
      ...(mod.scripts ?? {}),
      'events/story_test': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) {\n  await ctx.talk(0, '测试触发对话', 'talkname0', 1);\n}\n`,
    };

    const store = useGameStore.getState();
    store.setActiveMod(mod);
    store.startNewGame(undefined, false, scene.id);

    const runPromise = useGameStore.getState().triggerSceneEventById('trig_story');

    for (let i = 0; i < 40; i++) {
      if (useGameStore.getState().dialogue) break;
      await new Promise((r) => setTimeout(r, 15));
    }

    expect(useGameStore.getState().isEventRunning).toBe(true);
    expect(useGameStore.getState().isEventBlockingInput).toBe(true);
    const dlg = useGameStore.getState().dialogue;
    expect(dlg?.kind).toBe('talk');
    if (dlg && dlg.kind === 'talk') dlg.resolve();

    await runPromise;
    expect(useGameStore.getState().isEventRunning).toBe(false);
    expect(useGameStore.getState().isEventBlockingInput).toBe(false);
  });
});
