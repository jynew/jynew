import type * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import { retainWithinBudget } from '../core/AssetCache';
import type { GraphicsQuality } from '../core/types';
import type { ComposedSceneHandle } from './NativeSceneComposer';

const MiB = 1024 * 1024;

export function canReuseStaticScene(def: SceneDef): boolean {
  return /^\/assets\/jyx2-3d\/scenes\/[^?#]+\.glb$/i.test(def.sceneGltfUrl ?? '') &&
    !def.terrainEdits && !def.water && !def.foliage?.layers?.length;
}

/** Only the last map can be kept, and never at the cost of loading two large maps on small phones. */
export function returnSceneBudget(
  mobile: boolean, quality: GraphicsQuality, memoryGB?: number, software = false
): number {
  if (software || (memoryGB && memoryGB <= 2)) return 0;
  if (mobile) return (quality === 'low' || !memoryGB || memoryGB <= 4 ? 48 : 160) * MiB;
  if (quality === 'low' || (memoryGB && memoryGB <= 4)) return 96 * MiB;
  return (quality === 'medium' ? 192 : 384) * MiB;
}

/**
 * Keep scene geometry and GPU uploads only. The engine always rebuilds its
 * interaction proxies, navigation, boat, VFX and actors from the current save.
 * Checkpoint the original local pose before baked NPCs and chests are moved.
 */
export class SceneReturnCache {
  private previous?: {
    def: SceneDef;
    handle: ComposedSceneHandle;
    quality: GraphicsQuality;
    revision: number;
    restore?: () => Promise<void>;
  };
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

  contains(def: SceneDef): boolean {
    return this.previous?.def === def;
  }

  /** Consume before parking the outgoing map so A → B → A never retains a third map. */
  take(def: SceneDef, quality: GraphicsQuality, revision: number):
    ComposedSceneHandle | Promise<ComposedSceneHandle | null> | undefined {
    const saved = this.previous;
    this.previous = undefined;
    if (!saved) return;
    if (saved.def !== def || saved.revision !== revision || saved.quality !== quality) {
      saved.handle.dispose();
      return;
    }
    if (saved.restore) {
      return saved.restore().then(() => saved.handle, () => {
        // Failed decodes must retry through the normal GLB path. Do not show
        // a partially restored scene, even if the device went offline.
        saved.handle.dispose();
        return null;
      });
    }
    saved.handle.setPrefabSourceActive?.(true);
    return saved.handle;
  }

  release(def: SceneDef | null, handle: ComposedSceneHandle, budget: number): void {
    const reset = this.reset;
    this.reset = undefined;
    // A map may still be playable with a fallback texture. Retry the missing
    // files on the next visit instead of keeping the incomplete result alive.
    const missing = handle.textureReport?.failed || handle.textureReport?.terrainFailed;
    if (budget > 0 && !missing && def && this.quality && reset && reset(def, handle)) {
      const retained = retainWithinBudget(handle.root, budget);
      if (retained) {
        this.previous?.handle.dispose();
        handle.setPrefabSourceActive?.(false);
        this.previous = { def, handle, revision: this.revision, quality: this.quality, ...retained };
        return;
      }
    }
    handle.dispose();
  }

  clear(): void {
    this.reset = undefined;
    this.previous?.handle.dispose();
    this.previous = undefined;
  }
}
