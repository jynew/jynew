import type { SceneRenderer } from '../engine/SceneRenderer';

/**
 * The renderer of the gameplay view, exposed to engine-level MODs as
 * `jyx3.engine.renderer`. Frame listeners registered while no renderer exists are attached
 * when the next one is set, so MODs can subscribe before gameplay starts.
 */
let current: SceneRenderer | null = null;
const pending = new Set<(deltaMs: number) => void>();
const detachByListener = new Map<(deltaMs: number) => void, () => void>();

export function setActiveGameRenderer(renderer: SceneRenderer | null): void {
  for (const detach of detachByListener.values()) detach();
  detachByListener.clear();
  current = renderer;
  if (renderer) {
    for (const listener of pending) detachByListener.set(listener, renderer.addFrameListener(listener));
  }
}

export function getActiveGameRenderer(): SceneRenderer | null {
  return current;
}

export function addGameFrameListener(listener: (deltaMs: number) => void): () => void {
  pending.add(listener);
  if (current) detachByListener.set(listener, current.addFrameListener(listener));
  return () => {
    pending.delete(listener);
    detachByListener.get(listener)?.();
    detachByListener.delete(listener);
  };
}
