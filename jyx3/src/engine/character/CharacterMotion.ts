import * as THREE from 'three';
import type { AnimatedCharacterHandle, CharacterClipKey, PlayClipOptions } from '../core/types';

type ActionTable = AnimatedCharacterHandle['actions'];

const clipNames: Partial<Record<string, CharacterClipKey>> = {
  bigmapidle1: 'bigmap_idle1', bigmapidle2: 'bigmap_idle2', battleidle: 'battle_idle',
  swordattack: 'sword_attack', useitem: 'use_item', anqi: 'anqi', laying: 'laying',
  standup: 'stand_up', stun: 'stun', mazelook: 'maze_look', lookaround: 'look_around',
  lookaroundidle: 'look_around_idle', lookleft: 'look_left', turnaround: 'turn_around',
  faint: 'faint', drink: 'drink', search: 'search', pullsword: 'pull_sword',
};

function classify(name: string): CharacterClipKey | undefined {
  if (Object.hasOwn(clipNames, name)) return clipNames[name];
  if (/idle|stand/.test(name)) return 'idle';
  if (/run|sprint/.test(name)) return 'run';
  if (/walk|move/.test(name)) return 'walk';
  if (/attack|magic/.test(name)) return 'attack';
  if (name.includes('hit')) return 'hit';
  if (/die|death/.test(name)) return 'die';
}

function resolveClip(actions: ActionTable, key: CharacterClipKey) {
  if (actions[key]) return actions[key];
  switch (key) {
    case 'run': return actions.walk ?? actions.idle;
    case 'walk': return actions.run ?? actions.idle;
    case 'look_around':
    case 'maze_look':
    case 'look_left': return actions.look_around_idle ?? actions.bigmap_idle2 ?? actions.idle;
    case 'laying': return actions.faint ?? actions.die ?? actions.idle;
    case 'stand_up': return actions.bigmap_idle1 ?? actions.idle;
    case 'stun': return actions.hit ?? actions.idle;
    case 'faint': return actions.die ?? actions.idle;
    case 'pull_sword':
    case 'sword_attack':
    case 'use_item':
    case 'anqi': return actions.attack ?? actions.idle;
    case 'drink':
    case 'search': return actions.use_item ?? actions.idle;
    default: return actions.idle;
  }
}

const stride = (name: string) => name === 'walk' || name === 'run';

export function findClipByName(clips: THREE.AnimationClip[], targetName: string): THREE.AnimationClip | undefined {
  const trimmed = targetName.trim();
  if (!trimmed) return undefined;
  const exact = clips.find((c) => c.name === trimmed);
  if (exact) return exact;
  const lower = trimmed.toLowerCase();
  const byLower = clips.find((c) => c.name.toLowerCase() === lower);
  if (byLower) return byLower;
  const norm = lower.split('|').pop()!.replace(/[\s_-]/g, '');
  return clips.find((c) => c.name.toLowerCase().split('|').pop()!.replace(/[\s_-]/g, '') === norm);
}

/** Applies explicit `ModelProfile.clipMap` slot -> GLB clip name overrides onto an action table (#1560). */
export function applyCharacterClipMap(
  mixer: THREE.AnimationMixer | null,
  clips: THREE.AnimationClip[],
  actions: ActionTable,
  clipMap?: Record<string, string>
): void {
  if (!mixer || !clipMap || clips.length === 0) return;
  for (const [slot, clipName] of Object.entries(clipMap)) {
    if (!clipName) continue;
    const clip = findClipByName(clips, clipName);
    if (clip) {
      actions[slot as CharacterClipKey] = mixer.clipAction(clip);
    }
  }
}

/** A short blend starts from the actual pose, including an interrupted blend.
 * Restarting the same action with fadeIn would expose the bind pose for a frame. */
export function createCharacterMotion(
  root: THREE.Object3D,
  clips: THREE.AnimationClip[],
  clipMap?: Record<string, string>,
  forceMixer = false
) {
  const mixer = clips.length || forceMixer ? new THREE.AnimationMixer(root) : null;
  const actions: ActionTable = {};
  if (mixer && clips.length) {
    for (const clip of clips) {
      const name = clip.name.toLowerCase().split('|').pop()!.replace(/[\s_-]/g, '');
      const key = classify(name);
      if (key && (!actions[key] || name === key)) actions[key] = mixer.clipAction(clip);
    }
    applyCharacterClipMap(mixer, clips, actions, clipMap);
    actions.idle ??= mixer.clipAction(clips[0]);
    actions.idle.play();
  }
  let current = actions.idle;
  let currentAnim: CharacterClipKey | '' = current ? 'idle' : '';
  let onFinish: (() => void) | undefined;
  let completed = false;
  let endHold = 0;
  mixer?.addEventListener('finished', event => {
    if (event.action === current) completed = true;
  });

  const starts = new Map<THREE.AnimationAction, number>();
  let duration = 0, elapsed = 0;
  function play(name: CharacterClipKey, once = false, cb?: () => void, opts: PlayClipOptions = {}) {
    const target = resolveClip(actions, name);
    if (!target || !mixer) return;
    const rate = opts.timeScale ?? (name === 'run' && !actions.run ? 1.38 : 1);
    if (current === target && !once && target.loop === THREE.LoopRepeat && !opts.forceRestart && opts.startTime === undefined) {
      if (name !== currentAnim || opts.timeScale !== undefined) target.setEffectiveTimeScale(rate);
      currentAnim = name;
      return;
    }

    const sync = current && stride(currentAnim) && stride(name) && !opts.forceRestart;
    const phase = sync && current ? current.time / Math.max(0.001, current.getClip().duration) : 0;
    const clipDuration = target.getClip().duration;
    const sampled = target.getClip().name.startsWith('jyx2:');
    duration = opts.fadeDuration ?? (sampled ? 0.25 : name === 'hit' ? 0.06 : stride(name) ? 0.12 : 0.15);
    endHold = opts.endHold ?? (sampled && (name === 'attack' || name === 'hit') ? duration : 0);
    elapsed = 0;
    // Keep the sum of pose weights at one. Only actions that really contributed
    // to the previous frame may take part in the next transition.
    if (current) starts.set(current, current.getEffectiveWeight());
    const initialWeight = starts.has(target) ? target.getEffectiveWeight() : 0;
    starts.delete(target);
    for (const action of starts.keys()) {
      const weight = action.getEffectiveWeight();
      if (duration <= 0.02 || weight < 0.0001 || !action.enabled) {
        action.stop();
        starts.delete(action);
      } else starts.set(action, weight);
    }
    target.reset();
    target.time = opts.startTime === undefined ? phase * clipDuration
      : THREE.MathUtils.clamp(opts.startTime, 0, Math.max(0, clipDuration - 0.05));
    target.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    target.clampWhenFinished = opts.clampWhenFinished ?? once;
    target.setEffectiveWeight(starts.size ? initialWeight : 1).setEffectiveTimeScale(rate).play();
    current = target;
    currentAnim = name;
    completed = false;
    onFinish = once ? cb : undefined;
  }

  function update(dt: number) {
    if (!mixer) return;
    if (starts.size && current) {
      elapsed += dt * Math.abs(mixer.timeScale);
      const t = THREE.MathUtils.smoothstep(elapsed, 0, duration);
      let weight = 0;
      for (const [action, from] of starts) {
        if (t === 1) action.stop();
        else {
          const w = from * (1 - t);
          action.setEffectiveWeight(w);
          weight += w;
        }
      }
      current.setEffectiveWeight(Math.max(0, 1 - weight));
      if (t === 1) starts.clear();
    }
    const step = dt * Math.abs(mixer.timeScale);
    // Account for just the part of this frame *after* a non-looping clip ends.
    // A long frame must not consume the whole return-to-idle hold.
    const timeToEnd = endHold > 0 && !completed && current
      ? (current.getClip().duration - current.time) / Math.max(0.001, current.getEffectiveTimeScale())
      : 0;
    mixer.update(dt);
    // A callback may start another action. Run it after mixer iteration.
    if (completed) {
      endHold -= Math.max(0, step - timeToEnd);
      if (endHold > 1e-6) return;
      completed = false;
      const cb = onFinish;
      onFinish = undefined;
      cb?.();
    }
  }

  return { mixer, actions, play, update, get currentAnim() { return currentAnim; } };
}
