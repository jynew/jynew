import type * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import { isStockScene, parkSceneResources } from '../core/AssetCache';
import type { GraphicsQuality } from '../core/types';
import type { ComposedSceneHandle } from './NativeSceneComposer';

const MiB = 1024 * 1024;

export function canReuseStaticScene(def: SceneDef): boolean {
  return isStockScene(def.sceneGltfUrl, def.sceneMetaUrl) &&
    !def.terrainEdits && !def.water && !def.foliage?.layers?.length;
}

/** Total budget across all detached maps. */
export function returnSceneBudget(
  mobile: boolean, quality: GraphicsQuality, memoryGB?: number, software = false
): number {
  if (software || (memoryGB && memoryGB <= 2)) return 0;
  if (mobile) return (quality === 'low' || !memoryGB || memoryGB <= 4 ? 48 : 160) * MiB;
  if (quality === 'low' || (memoryGB && memoryGB <= 4)) return 96 * MiB;
  return (quality === 'medium' ? 192 : 384) * MiB;
}

interface SceneKey {
  def: SceneDef;
  quality: GraphicsQuality;
  revision: number;
}

interface SavedScene extends SceneKey {
  handle: ComposedSceneHandle;
  resources: ReturnType<typeof parkSceneResources>;
}

interface PendingScene extends SceneKey {
  claimed: boolean;
  wake: AbortController;
  result: Promise<ComposedSceneHandle | null>;
}

export interface ScenePreparation {
  isCancelled: () => boolean;
  /** Finish immediately when the player enters, or another scene replaces this one. */
  yieldToFrame: () => Promise<void>;
  isBackground: () => boolean;
}

function nextIdleFrame(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      signal.removeEventListener('abort', wake);
      resolve();
    };
    const idle = typeof requestIdleCallback === 'function';
    const id = idle ? requestIdleCallback(done, { timeout: 16 }) : window.setTimeout(done, 16);
    const wake = () => {
      if (idle) cancelIdleCallback(id);
      else clearTimeout(id);
      done();
    };
    signal.addEventListener('abort', wake);
  });
}

function incomplete(handle: ComposedSceneHandle): boolean {
  return !!(handle.metaError || handle.textureReport?.failed || handle.textureReport?.terrainFailed);
}

/**
 * Keep scene geometry and GPU uploads only. The engine always rebuilds its
 * interaction proxies, navigation, boat, VFX and actors from the current save.
 * Checkpoint the original local pose before baked NPCs and chests are moved.
 */
export class SceneReturnCache {
  private readonly saved: SavedScene[] = [];
  private pending?: PendingScene;
  private reset?: (def: SceneDef, handle: ComposedSceneHandle) => boolean;
  private revision = 0;
  private quality?: GraphicsQuality;

  capture(def: SceneDef, handle: ComposedSceneHandle, quality: GraphicsQuality, revision: number): void {
    this.reset = undefined;
    if (!handle.glbRoot || !canReuseStaticScene(def) || (def.sceneMetaUrl && !handle.meta)) return;
    this.revision = revision;
    this.quality = quality;
    const nodes: THREE.Object3D[] = [];
    handle.root.traverse(node => nodes.push(node));
    const parents = nodes.map(node => node.parent);
    const stride = 13;
    const pose = new Float64Array(nodes.length * stride);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i], offset = i * stride;
      node.position.toArray(pose, offset);
      node.quaternion.toArray(pose, offset + 3);
      node.scale.toArray(pose, offset + 7);
      pose[offset + 10] = +node.visible;
      pose[offset + 11] = node.layers.mask;
      pose[offset + 12] = +!!node.userData._jyx3BatchHidden;
    }
    this.reset = (current, outgoing) => {
      if (current !== def || outgoing !== handle) return false;
      // If a script changed the hierarchy, the only safe reset is a fresh composition.
      let next = 0, changed = false;
      handle.root.traverse(node => {
        if (nodes[next] !== node || (next > 0 && parents[next] !== node.parent)) changed = true;
        next++;
      });
      if (changed || next !== nodes.length) return false;
      handle.sceneMixer?.setTime(0);
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i], offset = i * stride;
        node.position.fromArray(pose, offset);
        node.quaternion.fromArray(pose, offset + 3);
        node.scale.fromArray(pose, offset + 7);
        node.visible = !!pose[offset + 10];
        node.layers.mask = pose[offset + 11];
        if (node.userData._batchedStaticSkinned) node.userData._jyx3BatchHidden = !!pose[offset + 12];
        if (node.matrixAutoUpdate) node.updateMatrix();
      }
      handle.root.updateMatrixWorld(true);
      return true;
    };
  }

  contains(def: SceneDef, quality?: GraphicsQuality, revision?: number): boolean {
    const match = (key: SceneKey) => key.def === def && (!quality || key.quality === quality) &&
      (revision === undefined || key.revision === revision);
    return !!(this.pending && match(this.pending)) || this.saved.some(match);
  }

  ready(def: SceneDef, quality: GraphicsQuality, revision: number, drawn?: WeakSet<ComposedSceneHandle>): boolean {
    return this.saved.some(entry => entry.def === def && entry.revision === revision &&
      entry.quality === quality && (!entry.resources.needsRestore || drawn?.has(entry.handle)));
  }

  /** A portal can prepare one detached destination. Only the active load
   * can acquire it, including while the GLTF is still being decoded. */
  prepare(key: SceneKey, budget: number, build: (task: ScenePreparation) => Promise<ComposedSceneHandle | null>,
    uploaded: (texture: THREE.Texture) => boolean): void {
    if (!budget || !canReuseStaticScene(key.def) || this.contains(key.def, key.quality, key.revision)) return;
    this.cancelPreparation();
    this.prune(key);
    const task: ScenePreparation = {
      isCancelled: () => !job.claimed && this.pending !== job,
      isBackground: () => this.pending === job,
      yieldToFrame: () => nextIdleFrame(job.wake.signal),
    };
    // Assign ownership before starting I/O. Both synchronous and asynchronous
    // failures must leave the normal foreground load available.
    const result = Promise.resolve().then(() => task.isCancelled() ? null : build(task)).then(handle => {
      if (!handle) return null;
      if (task.isCancelled() || !handle.glbRoot || incomplete(handle) || (key.def.sceneMetaUrl && !handle.meta)) {
        handle.dispose();
        return null;
      }
      if (job.claimed) return handle;
      this.park(key, handle, budget, uploaded);
      return null;
    }, () => null).finally(() => {
      if (this.pending === job) this.pending = undefined;
    });
    const job: PendingScene = { ...key, claimed: false, wake: new AbortController(), result };
    this.pending = job;
  }

  cancelPreparation(keep?: SceneDef): void {
    const job = this.pending;
    if (keep && job?.def === keep) return;
    this.pending = undefined;
    job?.wake.abort();
  }

  private prune({ def, quality, revision }: SceneKey): void {
    for (let i = this.saved.length - 1; i >= 0; i--) {
      const entry = this.saved[i];
      if (entry.revision !== revision || entry.quality !== quality ||
          (entry.def.id === def.id && entry.def !== def)) {
        this.saved.splice(i, 1);
        entry.handle.dispose();
      }
    }
  }

  /** Transfer ownership to the new load before parking the outgoing map. */
  take(def: SceneDef, quality: GraphicsQuality, revision: number):
    ComposedSceneHandle | Promise<ComposedSceneHandle | null> | undefined {
    const job = this.pending;
    if (job && job.def === def && job.quality === quality && job.revision === revision) {
      job.claimed = true;
    }
    this.cancelPreparation();
    this.prune({ def, quality, revision });
    const index = this.saved.findIndex(entry => entry.def === def);
    if (index < 0) return job?.claimed ? job.result : undefined;
    const [saved] = this.saved.splice(index, 1);
    const restore = saved.resources.restore();
    if (restore) {
      return restore.then(() => saved.handle, () => {
        // Failed decodes must retry through the normal GLB path. Do not show
        // a partially restored scene, even if the device went offline.
        saved.handle.dispose();
        return null;
      });
    }
    saved.handle.setPrefabSourceActive?.(true);
    return saved.handle;
  }

  release(def: SceneDef | null, handle: ComposedSceneHandle, budget: number,
    uploaded?: (texture: THREE.Texture) => boolean): void {
    const reset = this.reset;
    this.reset = undefined;
    // A map may still be playable with a fallback texture. Retry the missing
    // files on the next visit instead of keeping the incomplete result alive.
    if (budget > 0 && !incomplete(handle) && def && this.quality && reset && reset(def, handle)) {
      this.park({ def, revision: this.revision, quality: this.quality }, handle, budget, uploaded);
    } else {
      handle.dispose();
    }
  }

  private park(key: SceneKey, handle: ComposedSceneHandle, budget: number,
    uploaded?: (texture: THREE.Texture) => boolean): void {
    const resources = parkSceneResources(handle.root, uploaded);
    if (!resources.fit(budget)) {
      handle.dispose();
      return;
    }
    handle.setPrefabSourceActive?.(false);
    this.saved.unshift({ ...key, handle, resources });
    // Prefer the immediate return. Keep older rooms only if they fit in
    // the remaining space. Small devices retain just their last map.
    let remaining = budget - resources.bytes;
    const limit = budget >= 160 * MiB ? 3 : 1;
    for (let i = 1; i < this.saved.length;) {
      const entry = this.saved[i];
      if (i < limit && remaining > 0 && entry.resources.fit(remaining)) {
        remaining -= entry.resources.bytes;
        i++;
      } else {
        this.saved.splice(i, 1);
        entry.handle.dispose();
      }
    }
  }

  clear(): void {
    this.cancelPreparation();
    this.reset = undefined;
    for (const entry of this.saved) entry.handle.dispose();
    this.saved.length = 0;
  }
}
