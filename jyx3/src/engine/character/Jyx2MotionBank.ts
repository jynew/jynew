import * as THREE from 'three';
import { gunzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { withBasePath } from '../../platform/basePath';
import { fetchWithRetry } from '../../platform/resilientFetch';
import type { AnimatedCharacterHandle, CharacterClipKey } from '../core/types';

interface Binding {
  n: string; // Unity node name, before GLTFLoader's sanitization
  c: number;
  w: number[];
  a?: number[];
  b?: number[];
  s?: number;
  p?: number[];
  fix?: number[][];
}

interface Take {
  id: number;
  name: string;
  start: number;
  count: number;
  duration: number;
  loop: boolean;
  tracks?: Binding[];
}

/** A MOD skill's own pick of motion bank clips (see SkillDef.motion). */
export type SkillMotionOverride = Partial<Record<'idle' | 'move' | 'attack' | 'hurt' | 'stun', number>>;

interface SkillDisplay {
  name: string;
  idle: number;
  move: number;
  attack: number;
  hurt: number;
  stun: number;
}

export interface TimelineActor {
  model: string;
  id: number;
  duration: number;
  world: number[];
  effect?: string;
}

interface MotionIndex {
  skins: Record<string, string>;
  timelines: Record<string, TimelineActor[]>;
  version: number;
  curves: [offset: number, frames: number, stride: number][];
  rigs: Record<string, Binding[]>;
  clips: Record<number, Take>;
  local: Record<string, Record<number, Take>>;
  controllers: Record<string, number>;
  skills: Record<string, Record<string, SkillDisplay>>;
  battleTransforms?: Record<string, number[]>;
  defaults: {
    idle: number; walk: number; move: number; battle_idle: number; hurt: number; stun: number;
    die: number[]; worldIdle: number[]; anqi: number; use_item: number;
  };
}

export function jyx2ModelName(url: string) {
  return /(?:^|\/)assets\/jyx2-3d\/models\/([^/?#]+)\.glb(?:[?#]|$)/i.exec(url)?.[1];
}

/** One shared bank. Expand only the clips requested by visible actors. */
export class Jyx2MotionBank {
  readonly index: MotionIndex;
  private readonly samples: Int16Array;
  private readonly cache = new Map<string, THREE.AnimationClip>();

  static async fromResponse(res: Response) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    // Let the browser decompress the bank as it downloads. Older WebViews
    // and the offline verification tool use the same decoder after inflate.
    if (res.body && typeof DecompressionStream !== 'undefined') {
      const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
      const data = await new Response(stream).arrayBuffer();
      return new Jyx2MotionBank(new Uint8Array(data), 'raw');
    }
    return new Jyx2MotionBank(new Uint8Array(await res.arrayBuffer()));
  }

  private readonly lowerRigs = new Map<string, string>();
  private readonly lowerLocal = new Map<string, string>();
  private readonly lowerTransforms = new Map<string, string>();

  constructor(bytes: Uint8Array, format: 'gzip' | 'raw' = 'gzip') {
    const data = format === 'gzip' ? gunzipSync(bytes) : bytes;
    const length = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
    this.index = JSON.parse(new TextDecoder().decode(data.subarray(4, length + 4)));
    if (this.index.version !== 1) throw new Error('Unsupported JYX2 motion bank');
    this.samples = new Int16Array(data.buffer, data.byteOffset + 4 + length + (length % 2));
    for (const k of Object.keys(this.index.rigs ?? {})) this.lowerRigs.set(k.toLowerCase(), k);
    for (const k of Object.keys(this.index.local ?? {})) this.lowerLocal.set(k.toLowerCase(), k);
    for (const k of Object.keys(this.index.battleTransforms ?? {})) this.lowerTransforms.set(k.toLowerCase(), k);
  }

  /** The character exporter normalizes the outer transform. Restore it on
   * the battle model only, leaving the grid, ring and scene actors alone. */
  applyBattleTransform(model: string, root: THREE.Object3D) {
    const resolved =
      this.index.battleTransforms?.[model] !== undefined
        ? model
        : this.lowerTransforms.get(model.toLowerCase());
    const values = resolved ? this.index.battleTransforms?.[resolved] : undefined;
    if (!values) return;
    root.scale.fromArray(values);
    root.quaternion.fromArray(values, 3).normalize();
    root.updateMatrixWorld(true);
  }

  display(modId: string, skillId?: string, name?: string): SkillDisplay | undefined {
    const exact = skillId !== undefined ? this.index.skills[modId]?.[skillId] : undefined;
    if (exact || !name) return exact;
    // Local copies may have a different MOD ID. Never guess by skill number across MODs.
    for (const table of Object.values(this.index.skills)) {
      const display = Object.values(table).find(s => s.name === name);
      if (display) return display;
    }
  }

  clip(model: string, id: number): THREE.AnimationClip | undefined {
    const lower = model.toLowerCase();
    const localKey = this.index.local[model] ? model : (this.lowerLocal.get(lower) ?? model);
    const rigKey = this.index.rigs[model] ? model : (this.lowerRigs.get(lower) ?? model);
    const key = rigKey + '/' + id;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const take = this.index.local[localKey]?.[id] ?? this.index.clips[id];
    const bindings = take?.tracks ?? this.index.rigs[rigKey];
    if (!take || !bindings) return;
    const times = new Float32Array(take.count);
    const single = new Float32Array(1);
    for (let i = 0; i < take.count; i++) times[i] = take.duration * i / (take.count - 1);
    const tracks: THREE.KeyframeTrack[] = [];
    const q = new THREE.Quaternion(), pre = new THREE.Quaternion(), post = new THREE.Quaternion();
    for (const bind of bindings) {
      const node = THREE.PropertyBinding.sanitizeNodeName(bind.n);
      if (bind.p) {
        tracks.push(new THREE.VectorKeyframeTrack(node + '.position', single, bind.p));
        continue;
      }
      const [offset, frames, width] = this.index.curves[bind.c];
      const count = frames === 1 ? 1 : take.count;
      const values = new Float32Array(count * width);
      // Curves are stored channel-major. The factorization and quantization
      // both happen offline, so playback uses ordinary Three.js animation tracks.
      let read = offset + take.start;
      for (const weight of bind.w) {
        for (let axis = 0; axis < width; axis++, read += frames) {
          for (let f = 0, i = axis; f < count; f++, i += width) {
            values[i] += weight * this.samples[read + f];
          }
        }
      }
      if (bind.fix) {
        for (const fix of bind.fix) {
          const f = fix[0] - take.start;
          if (f < 0) continue;
          if (f >= count) break;
          for (let i = 0; i < width; i++) values[f * width + i] = fix[i + 1];
        }
      }
      const time = count === 1 ? single : times;
      if (width === 4) {
        if (bind.a && bind.b) {
          pre.fromArray(bind.a);
          post.fromArray(bind.b);
        }
        for (let i = 0; i < values.length; i += 4) {
          q.fromArray(values, i).normalize();
          if (bind.a) q.premultiply(pre).multiply(post);
          q.toArray(values, i);
        }
        tracks.push(new THREE.QuaternionKeyframeTrack(node + '.quaternion', time, values));
      } else {
        if (bind.s) for (let i = 0; i < values.length; i++) values[i] /= bind.s;
        tracks.push(new THREE.VectorKeyframeTrack(node + '.position', time, values));
      }
    }
    const clip = new THREE.AnimationClip('jyx2:' + take.name, take.duration, tracks);
    if (this.cache.size >= 192) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, clip);
    return clip;
  }
}

let bankPromise: Promise<Jyx2MotionBank | null> | undefined;
let resolvedBank: Jyx2MotionBank | null = null;

export function peekJyx2MotionBank(): Jyx2MotionBank | null {
  return resolvedBank;
}

export function loadJyx2MotionBank() {
  return bankPromise ??= fetchWithRetry(
    withBasePath('/assets/jyx2-3d/motion.bin'),
    undefined,
    { retries: 3, timeoutMs: 45_000 }
  )
    .then(Jyx2MotionBank.fromResponse)
    .then((bank) => {
      resolvedBank = bank;
      return bank;
    })
    .catch(err => {
      bankPromise = undefined;
      console.warn('JYX2 动作包不可用，沿用模型内置动作', err);
      return null;
    });
}

export function connectJyx2Motions(
  model: string,
  bank: Jyx2MotionBank,
  mixer: THREE.AnimationMixer,
  actions: AnimatedCharacterHandle['actions']
) {
  const defaults = bank.index.defaults;
  const builtIn = { ...actions };
  function bind(name: CharacterClipKey, id: number) {
    const clip = bank.clip(model, id);
    actions[name] = clip ? mixer.clipAction(clip) : builtIn[name];
    return Boolean(clip);
  }
  const locomotion = bind('walk', defaults.walk);
  if (locomotion) actions.run = actions.walk;
  bind('idle', defaults.idle);
  bind('bigmap_idle1', defaults.worldIdle[0]);
  bind('bigmap_idle2', defaults.worldIdle[1]);
  bind('use_item', defaults.use_item);
  bind('anqi', defaults.anqi);

  function equip(mod: string, id?: string, name?: string, override?: SkillMotionOverride) {
    const found = bank.display(mod, id, name);
    const pick = (key: keyof SkillMotionOverride): number =>
      override?.[key] !== undefined && override[key]! >= 0 ? override[key]! : (found?.[key] ?? -1);
    const display = override || found
      ? { idle: pick('idle'), move: pick('move'), hurt: pick('hurt'), stun: pick('stun'), attack: pick('attack') }
      : undefined;
    bind('battle_idle', display && display.idle >= 0 ? display.idle : defaults.battle_idle);
    bind('run', display && display.move >= 0 ? display.move : defaults.move);
    bind('hit', display && display.hurt >= 0 ? display.hurt : defaults.hurt);
    bind('stun', display && display.stun >= 0 ? display.stun : defaults.stun);
    return bind('attack', display?.attack ?? -1);
  }

  function controller(path: string) {
    const key = path.split(/[\\/]/).pop()?.replace(/\.controller$/i, '').toLowerCase();
    if (!key || !Object.hasOwn(bank.index.controllers, key)) return;
    const id = bank.index.controllers[key];
    if (!bind('story', id)) return;
    return bank.index.local[model]?.[id] ?? bank.index.clips[id];
  }
  function die() {
    const list = defaults.die;
    bind('die', list[Math.floor(Math.random() * list.length)]);
  }
  return { locomotion, equip, controller, die };
}
