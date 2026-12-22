import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { disposeObjectSubtree, loadSceneGlb } from '../core/AssetCache';
import { findSceneSkinModel } from '../../assets/modelProfiles';
import type { AnimatedCharacterHandle } from '../core/types';
import { Jyx2VfxRuntime } from '../battle/Jyx2VfxPlayer';
import { applyNativeWuxiaMaterials } from '../pipeline/NativeMaterialSystem';
import { loadNativeCharacter } from './CharacterAnimator';
import type { CharacterController } from './CharacterController';
import { loadJyx2MotionBank, type Jyx2MotionBank, type TimelineActor } from './Jyx2MotionBank';

export interface TimelineOptions {
  movePlayer?: boolean;
  cmdId?: number;
  simple?: { hidePlayer: boolean; hideUI: boolean };
}

interface Host {
  world: THREE.Group;
  player: CharacterController;
  find: (path: string) => THREE.Object3D | undefined;
  handle: (path: string) => AnimatedCharacterHandle | undefined;
  prepare: (group: THREE.Object3D) => void;
  focus: (point: THREE.Vector3 | null) => void;
  complete: (cmd: number) => void;
}

interface Pose {
  apply: (time: number) => void;
  restore: () => void;
}

interface Shot {
  name: string;
  target?: string;
  id?: number;
  speed: number;
  simple: boolean;
  time: number;
  duration: number;
  ready: boolean;
  cleanup: Array<() => void>;
  poses: Pose[];
  follow: THREE.Object3D[];
}

function nodeName(node: THREE.Object3D) {
  return THREE.PropertyBinding.sanitizeNodeName(node.userData.name || node.name);
}

/** Scene GLBs contain repeated skeletons. Resolve tracks inside just this
 * actor, preserving Unity's node names before GLTFLoader added suffixes.
 * Apply after the ambient scene mixer so static end poses also stay put. */
export function bindStoryPose(root: THREE.Object3D, clip: THREE.AnimationClip): Pose {
  const nodes = new Map<string, THREE.Object3D>();
  root.traverse(node => {
    const key = nodeName(node);
    if (!nodes.has(key) || (node as THREE.Bone).isBone) nodes.set(key, node);
  });
  nodes.set('__actorRoot', root);
  const write: Array<(time: number) => void> = [];
  const reset: Array<() => void> = [];
  for (const track of clip.tracks) {
    const [name, property] = track.name.split('.');
    const node = nodes.get(name);
    if (!node) continue;
    const sampler = track.createInterpolant();
    if (property === 'position') {
      const base = node.position.clone();
      write.push(time => {
        node.position.fromArray(sampler.evaluate(time));
        if (node === root) node.position.add(base);
      });
      reset.push(() => node.position.copy(base));
    } else if (property === 'quaternion') {
      const base = node.quaternion.clone();
      write.push(time => {
        node.quaternion.fromArray(sampler.evaluate(time));
        if (node === root) node.quaternion.premultiply(base);
      });
      reset.push(() => node.quaternion.copy(base));
    }
  }
  return {
    apply(time) { for (const fn of write) fn(time); },
    restore() { for (const fn of reset) fn(); },
  };
}

function skinNames(root: THREE.Object3D): string[] {
  const names: string[] = [];
  root.traverse(node => {
    if (!(node as THREE.SkinnedMesh).isSkinnedMesh) return;
    // A skin with several materials loads as a group named after it, holding `<mesh>_1`, `<mesh>_2`, …
    for (const n of [node, node.parent]) if (n) names.push(String(n.userData.name || n.name));
  });
  return names;
}

/** A MOD character model playing story controllers in place of the scene's own mesh. */
interface StandIn {
  handle: AnimatedCharacterHandle;
  hidden: THREE.Object3D[];
}

function embeddedModel(root: THREE.Object3D, bank: Jyx2MotionBank) {
  let result: string | undefined;
  root.traverse(node => {
    if ((node as THREE.SkinnedMesh).isSkinnedMesh) {
      result ??= bank.index.skins[String(node.userData.name || node.name).toLowerCase()];
    }
  });
  return result;
}

/** Independent timelines allow e.g. the player to turn while the doll jumps. */
export class StoryMotion {
  private shots = new Map<string, Shot>();
  private controllers = new Map<string, { path: string; pose?: Pose; time: number; duration: number; loop: boolean }>();
  private standIns = new Map<string, StandIn>();
  private effects: Jyx2VfxRuntime;
  private focusShot?: Shot;
  private center = new THREE.Vector3();
  private point = new THREE.Vector3();

  constructor(private readonly host: Host) {
    this.effects = new Jyx2VfxRuntime(host.world);
  }

  setController(role: string, path: string) {
    const key = role.replace(/^Level\//, '');
    const old = this.controllers.get(key);
    if (old?.path === path) return;
    old?.pose?.restore();
    const node = this.host.handle(key)?.modelRoot ?? this.host.find(key);
    if (!node) return;
    const record = { path, time: 0, duration: 0, loop: false };
    this.controllers.set(key, record);
    void loadJyx2MotionBank().then(bank => {
      if (!bank || this.controllers.get(key) !== record) return;
      const name = path.split(/[\\/]/).pop()?.replace(/\.controller$/i, '').toLowerCase();
      const model = embeddedModel(node, bank);
      if (!name) return;
      if (!model) {
        void this.playOnStandIn(key, path, node, () => this.controllers.get(key) === record);
        return;
      }
      const id = bank.index.controllers[name];
      const take = bank.index.local[model]?.[id] ?? bank.index.clips[id];
      const clip = bank.clip(model, id);
      if (!clip || !take) return;
      const pose = bindStoryPose(node, clip);
      this.controllers.set(key, { path, time: 0, duration: clip.duration, loop: take.loop, pose });
      pose.apply(0);
    });
  }

  /**
   * The scene skeleton is unknown to the motion bank (a MOD's own character). Its battle model does
   * have a bank rig, so that model takes the actor's place for the controller.
   */
  private async playOnStandIn(key: string, path: string, node: THREE.Object3D, current: () => boolean) {
    let standIn = this.standIns.get(key);
    if (!standIn) {
      const url = findSceneSkinModel(skinNames(node));
      if (!url) return;
      const handle = await loadNativeCharacter(url, undefined, { enableOutlines: false }).catch(err => {
        console.warn('剧情替身模型加载失败', url, err);
        return null;
      });
      if (!handle || !current()) {
        if (handle) disposeObjectSubtree(handle.group);
        return;
      }
      standIn = this.standIns.get(key);
      if (standIn) disposeObjectSubtree(handle.group);
      else {
        const hidden = node.children.filter(child => child.visible);
        for (const child of hidden) child.visible = false;
        this.host.prepare(handle.group);
        node.add(handle.group);
        standIn = { handle, hidden };
        this.standIns.set(key, standIn);
      }
    }
    const take = standIn.handle.bindStoryController?.(path);
    standIn.handle.play(take ? 'story' : 'idle', take ? !take.loop : false, undefined, { fadeDuration: 0 });
  }

  play(name: string, tagRole: string, speed: number, opts: TimelineOptions, fallback: () => void) {
    const target = opts.simple ? undefined : (tagRole || 'PLAYER');
    this.stop(name);
    for (const shot of this.shots.values()) {
      if (target && target === shot.target) this.stop(shot.name);
    }
    const shot: Shot = {
      name, target, id: opts.cmdId, simple: Boolean(opts.simple), time: 0,
      duration: 0, speed: Math.max(0.01, speed || 1), ready: false, cleanup: [], poses: [], follow: [],
    };
    this.shots.set(name, shot);
    void this.prepare(shot, tagRole, opts).then(ok => {
      if (this.shots.get(name) !== shot) return;
      if (!ok) {
        this.stop(name);
        fallback();
      } else {
        shot.ready = true;
      }
    }).catch(err => {
      if (this.shots.get(name) !== shot) return;
      this.stop(name);
      console.warn('剧情动作加载失败', name, err);
      fallback();
    });
  }

  private async prepare(shot: Shot, tagRole: string, opts: TimelineOptions) {
    const bank = await loadJyx2MotionBank();
    const actors = bank?.index.timelines[shot.name];
    if (!bank || !actors?.length || this.shots.get(shot.name) !== shot) return false;
    const { player } = this.host;
    shot.duration = Math.max(...actors.map(a => a.duration));
    if (opts.simple) {
      await Promise.all(actors.map(actor => this.spawnActor(shot, bank, actor)));
      if (this.shots.get(shot.name) !== shot) return false;
      if (opts.simple.hidePlayer && player.modelHandle?.group.visible) {
        player.setVisible(false);
        shot.cleanup.push(() => player.setVisible(true));
      }
      const hidden = tagRole && (this.host.handle(tagRole)?.group ?? this.host.find(tagRole));
      if (hidden && hidden.visible) {
        hidden.visible = false;
        shot.cleanup.push(() => { hidden.visible = true; });
      }
      if (shot.follow.some(obj => obj.getWorldPosition(this.point).distanceTo(player.pos) > 7)) {
        this.focusShot = shot;
      }
      return true;
    }

    const actor = actors[0];
    const main = shot.target === 'PLAYER';
    const root = main ? player.modelHandle?.modelRoot :
      this.host.handle(tagRole)?.modelRoot ?? this.host.find(tagRole);
    const clip = bank.clip(actor.model, actor.id);
    if (!root || !clip) return false;
    if (main && opts.movePlayer) {
      const m = new THREE.Matrix4().fromArray(actor.world);
      const p = new THREE.Vector3().setFromMatrixPosition(m);
      const rotY = new THREE.Euler().setFromRotationMatrix(m, 'YXZ').y;
      player.setPosition({ x: p.x, y: p.y, z: p.z, rotY }, true);
    }
    const pose = bindStoryPose(root, clip);
    shot.poses.push(pose);
    shot.cleanup.push(pose.restore);
    pose.apply(0);
    return true;
  }

  private async spawnActor(shot: Shot, bank: Jyx2MotionBank, actor: TimelineActor) {
    const world = new THREE.Matrix4().fromArray(actor.world);
    if (actor.effect) {
      this.effects.spawn(actor.effect, new THREE.Vector3().setFromMatrixPosition(world), {
        duration: actor.duration, rotY: new THREE.Euler().setFromRotationMatrix(world, 'YXZ').y,
      });
      return;
    }
    const clip = bank.clip(actor.model, actor.id);
    if (!clip) throw new Error('Missing track ' + actor.model);
    const placement = new THREE.Group();
    placement.name = shot.name;
    world.decompose(placement.position, placement.quaternion, placement.scale);
    let root: THREE.Object3D;
    let release: () => void;
    const original = actor.model === 'Sulan' ? this.host.find('NPC/粟兰') : undefined;
    if (original) {
      // Reuse the existing scene materials. The clone owns only the skeleton.
      root = cloneSkeleton(original);
      release = () => root.traverse(n => (n as THREE.SkinnedMesh).skeleton?.dispose());
    } else if (actor.model === 'Mochuanlin') {
      // This story-only model is embedded in the home scene, with no separate GLB.
      const { scene } = await loadSceneGlb('/assets/jyx2-3d/scenes/sample/00_mochuanlinju.glb');
      const actorNode = scene.getObjectByName('莫穿林');
      if (!actorNode) {
        disposeObjectSubtree(scene);
        throw new Error('Missing 莫穿林');
      }
      root = actorNode;
      applyNativeWuxiaMaterials(root, { defaultShader: 'character' });
      release = () => { disposeObjectSubtree(root); disposeObjectSubtree(scene); };
    } else {
      const handle = await loadNativeCharacter('/assets/jyx2-3d/models/' + actor.model + '.glb');
      handle.mixer?.stopAllAction();
      root = handle.group;
      release = () => disposeObjectSubtree(root);
    }
    if (this.shots.get(shot.name) !== shot) { release(); return; }
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.scale.setScalar(1);
    root.visible = true;
    placement.add(root);
    this.host.prepare(placement);
    this.host.world.add(placement);
    shot.cleanup.push(() => { placement.removeFromParent(); release(); });
    const pose = bindStoryPose(root, clip);
    shot.poses.push(pose);
    pose.apply(0);
    shot.follow.push(root);
  }

  update(dt: number, camera: THREE.Camera) {
    for (const state of this.controllers.values()) {
      if (!state.pose) continue;
      state.time += dt;
      state.pose.apply(state.loop ? state.time % state.duration : Math.min(state.duration, state.time));
    }
    for (const standIn of this.standIns.values()) standIn.handle.update(dt);
    for (const shot of this.shots.values()) {
      if (!shot.ready) continue;
      shot.time = Math.min(shot.duration, shot.time + dt * shot.speed);
      for (const pose of shot.poses) pose.apply(shot.time);
      if (shot.time >= shot.duration) {
        if (shot.simple) this.stop(shot.name);
        else this.complete(shot);
      }
    }
    if (this.focusShot) {
      this.center.set(0, 0, 0);
      for (const actor of this.focusShot.follow) this.center.add(actor.getWorldPosition(this.point));
      this.host.focus(this.center.divideScalar(this.focusShot.follow.length));
    }
    this.effects.update(dt, camera);
  }

  private complete(shot: Shot) {
    if (shot.id === undefined) return;
    this.host.complete(shot.id);
    shot.id = undefined;
  }

  stop(name?: string) {
    for (const [key, shot] of this.shots) {
      if (name && name !== key) continue;
      this.shots.delete(key);
      this.complete(shot);
      if (shot === this.focusShot) {
        this.focusShot = undefined;
        this.host.focus(null);
      }
      for (const release of shot.cleanup) release();
    }
    if (!name) this.effects.clear();
  }

  clear() {
    this.stop();
    for (const state of this.controllers.values()) state.pose?.restore();
    this.controllers.clear();
    for (const { handle, hidden } of this.standIns.values()) {
      handle.group.removeFromParent();
      disposeObjectSubtree(handle.group);
      for (const child of hidden) child.visible = true;
    }
    this.standIns.clear();
  }
}
