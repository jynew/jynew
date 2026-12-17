import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterMotion } from '../character/CharacterMotion';

function fixture(...names: string[]) {
  const root = new THREE.Group();
  const clips = names.map((name, index) => new THREE.AnimationClip(name, name === 'Run' ? 0.5 : 1, [
    new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [index + 1, index + 1]),
  ]));
  return { root, motion: createCharacterMotion(root, clips) };
}

describe('character motion', () => {
  it('retimes a shared walk clip without resetting the stride or losing weight', () => {
    const { root, motion } = fixture('Idle', 'Walk');
    motion.play('walk');
    motion.update(0.32);
    const walk = motion.actions.walk!;
    motion.play('run');
    expect(walk.time).toBeCloseTo(0.32);
    motion.update(0.1);
    expect(walk.time).toBeCloseTo(0.458);
    expect(walk.getEffectiveWeight()).toBe(1);
    expect(root.position.x).toBe(2);
    motion.play('walk');
    expect(walk.time).toBeCloseTo(0.458);
    expect(walk.timeScale).toBe(1);
  });

  it('preserves normalized foot phase between different clips, regardless of import order', () => {
    const { motion } = fixture('Run', 'Armature|Walk', 'Idle');
    motion.play('walk');
    motion.update(0.4);
    motion.play('run');
    expect(motion.actions.run?.time).toBeCloseTo(0.2);
    motion.update(0.18);
    expect(motion.actions.walk?.isScheduled()).toBe(false);
    expect(motion.actions.run?.time).toBeCloseTo(0.38);
    motion.play('walk');
    expect(motion.actions.walk?.time).toBeCloseTo(0.76);
  });

  it('interrupts blends without a pose jump, stale callback or idle weight leak', () => {
    const { root, motion } = fixture('Idle', 'Walk', 'BattleIdle', 'BeHit', 'SwordAttack');
    const cancelled = vi.fn();
    motion.play('sword_attack', true, cancelled);
    motion.update(0.034);
    for (const state of ['walk', 'hit', 'battle_idle', 'hit', 'walk', 'idle'] as const) {
      const before = root.position.x;
      motion.play(state);
      motion.update(0);
      expect(root.position.x).toBeCloseTo(before, 5);
      motion.update(0.018);
      const weights = Object.values(motion.actions).filter(a => a.isScheduled()).map(a => a.getEffectiveWeight());
      expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    }
    motion.update(1.5);
    expect(root.position.x).toBe(1);
    expect(cancelled).not.toHaveBeenCalled();
    expect(Object.values(motion.actions).filter(a => a.isScheduled())).toEqual([motion.actions.idle]);
  });

  it('supports immediate scripted cuts, clamping and chaining one-shots at battle speed', () => {
    const { root, motion } = fixture('Idle', 'Attack', 'Die');
    const done = vi.fn(() => motion.play('die', true));
    motion.mixer!.timeScale = 1.75;
    motion.play('attack', true, done, { startTime: 0.6, fadeDuration: 0 });
    motion.update(0);
    expect(root.position.x).toBe(2);
    motion.update(0.25);
    expect(motion.currentAnim).toBe('die');
    motion.update(0.72);
    motion.update(0.2);
    expect(root.position.x).toBeCloseTo(3, 6);
    expect(done).toHaveBeenCalledTimes(1);
    expect(motion.actions.die?.paused).toBe(true);
    motion.play('die', true, undefined, { forceRestart: true });
    motion.update(0.1);
    expect(motion.actions.die?.time).toBeCloseTo(0.175);
    expect(root.position.x).toBeCloseTo(3, 6);
  });

  it('can return from a fallback one-shot to the same clip on a loop', () => {
    const { motion } = fixture('Idle');
    motion.play('look_around', true, () => motion.play('idle'));
    motion.update(1.1);
    motion.update(0.2);
    expect(motion.currentAnim).toBe('idle');
    expect(motion.actions.idle?.time).toBeCloseTo(0.2);
    expect(motion.actions.idle?.isRunning()).toBe(true);
  });
});
