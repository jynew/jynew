import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { TEST_MOD } from '../../core/__tests__/fixtures/testModFixture';
import { useGameStore } from '../../store/gameStore';
import { CharacterController } from '../character/CharacterController';
import { createCharacterMotion } from '../character/CharacterMotion';
import type { AnimatedCharacterHandle } from '../core/types';
import { isPointInsideTrigger } from '../WuxiaEngine';
import type { CharacterRig } from '../pipeline/WuxiaPrefabs';

function createTestHandle(...clipNames: string[]): AnimatedCharacterHandle {
  const group = new THREE.Group();
  const modelRoot = new THREE.Group();
  group.add(modelRoot);
  const clips = clipNames.map(
    (name, idx) =>
      new THREE.AnimationClip(name, 1, [
        new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [idx + 1, idx + 1]),
      ])
  );
  const motion = createCharacterMotion(modelRoot, clips);
  return {
    group,
    modelRoot,
    ringMesh: new THREE.Mesh(),
    contactShadow: new THREE.Mesh(),
    mixer: motion.mixer,
    actions: motion.actions,
    get currentAnim() {
      return motion.currentAnim;
    },
    setTimeScale() {},
    triggerHitFlash() {},
    play(name, once, cb, opts) {
      motion.play(name, once, cb, opts);
    },
    setLocomotion(sprinting) {
      motion.play(sprinting ? 'run' : 'walk');
    },
    update(dt) {
      motion.update(dt);
    },
  };
}

function attachControllerRig(ctrl: CharacterController, handle: AnimatedCharacterHandle): void {
  (ctrl as unknown as { gltfHandle: AnimatedCharacterHandle | null }).gltfHandle = handle;
}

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

  it('transitions running or walking player to idle on stopMovement(true) when no cutscene anim is active', () => {
    const worldGroup = new THREE.Group();
    const ctrl = new CharacterController(worldGroup);
    const handle = createTestHandle('Idle', 'Walk', 'Run');
    attachControllerRig(ctrl, handle);

    ctrl.navigateTo(new THREE.Vector3(0, 0, 10), true);
    handle.play('run');
    expect(handle.currentAnim).toBe('run');

    ctrl.stopMovement(true);
    expect(handle.currentAnim).toBe('idle');

    handle.play('walk');
    expect(handle.currentAnim).toBe('walk');

    ctrl.stopMovement(true);
    expect(handle.currentAnim).toBe('idle');
  });

  it('preserves active cutscene animation across stopMovement(true)', () => {
    const worldGroup = new THREE.Group();
    const ctrl = new CharacterController(worldGroup);
    const handle = createTestHandle('Idle', 'Laying');
    attachControllerRig(ctrl, handle);

    ctrl.playCutsceneAnim('laying', true);
    expect(handle.currentAnim).toBe('laying');

    ctrl.stopMovement(true);
    expect(handle.currentAnim).toBe('laying');
  });

  it('preserves scripted auto-walk across stopMovement(true)', () => {
    const worldGroup = new THREE.Group();
    const ctrl = new CharacterController(worldGroup);
    const handle = createTestHandle('Idle', 'Walk', 'Run');
    attachControllerRig(ctrl, handle);

    ctrl.navigateToWithCallback(new THREE.Vector3(10, 0, 10), () => {}, 0.5, true);
    handle.play('walk');

    ctrl.stopMovement(true);
    expect(ctrl.hasScriptedAutoWalk()).toBe(true);
    expect(handle.currentAnim).toBe('walk');
  });

  it('resets lingering locomotion to idle in gltfHandleUpdateOnly and relaxes fallbackRig pose', () => {
    const worldGroup = new THREE.Group();
    const ctrl = new CharacterController(worldGroup);
    const handle = createTestHandle('Idle', 'Run');
    attachControllerRig(ctrl, handle);

    handle.play('run');
    ctrl.gltfHandleUpdateOnly(0.1, 1.0);
    expect(handle.currentAnim).toBe('idle');

    // Also verify procedural fallbackRig relaxes toward idle pose during blocked updates
    const rigCtrl = new CharacterController(worldGroup);
    void rigCtrl.initPlayer(TEST_MOD.scenes[0], 'hero', undefined, {
      visible: true,
      isCancelled: () => false,
    });
    const fallbackRig = (rigCtrl as unknown as { fallbackRig: CharacterRig | null }).fallbackRig!;
    expect(fallbackRig).toBeTruthy();
    fallbackRig.leftLeg.rotation.x = 0.55;
    rigCtrl.gltfHandleUpdateOnly(0.2, 1.0);
    expect(Math.abs(fallbackRig.leftLeg.rotation.x)).toBeLessThan(0.1);
  });

  it('evaluates rectangular trigger halfExtents for scene 25 (武道大会) and scene 83 (圣堂)', () => {
    // Row 131: scene 25 trig_25_2_0 (lua:2028) vs event 936 end marker 2526 (-12.35, 2, 19.03)
    const trig25 = {
      position: { x: -12.53, z: 13.95 },
      radius: 2.6,
      halfExtents: { x: 5.38, z: 1.5 },
    };
    expect(isPointInsideTrigger(-12.35, 19.03, trig25, 0)).toBe(false);
    expect(isPointInsideTrigger(-12.35, 19.03, trig25, 0.45)).toBe(false);
    expect(isPointInsideTrigger(-12.53, 14.5, trig25, 0)).toBe(true);
    expect(isPointInsideTrigger(-8.0, 14.0, trig25, 0)).toBe(true);

    // Row 132: scene 83 trig_83_4_1 (lua:1015) behind iron gate at z=-9.473 (front face -9.223)
    const trig83 = {
      position: { x: -5.2, z: -11.25 },
      radius: 1.55,
      halfExtents: { x: 2.03, z: 1.0 },
    };
    // Standing in front of the iron gate or at first pedestal (z=-8.2) must NOT trigger 1015
    expect(isPointInsideTrigger(-5.2, -9.223, trig83, 0)).toBe(false);
    expect(isPointInsideTrigger(-5.2, -8.2, trig83, 0)).toBe(false);
    expect(isPointInsideTrigger(-5.2, -9.8, trig83, 0)).toBe(false);
    // Walking past the gate behind z=-10.25 must trigger 1015
    expect(isPointInsideTrigger(-5.2, -10.8, trig83, 0)).toBe(true);
  });

  it('falls back to circular radius check when halfExtents is omitted', () => {
    const trig = { position: { x: 0, z: 0 }, radius: 2.0 };
    expect(isPointInsideTrigger(1.4, 1.4, trig, 0)).toBe(true);
    expect(isPointInsideTrigger(2.1, 0, trig, 0)).toBe(false);
    expect(isPointInsideTrigger(2.4, 0, trig, 0.45)).toBe(true);
  });
});
