import * as THREE from 'three';
import type { ModelStyle } from '../../core/schema/modSchema';
import {
  disposeObjectSubtree,
  loadNativeModelAsset,
  waitForPendingTextures,
} from '../core/AssetCache';
import { createCharacterRig } from '../pipeline/WuxiaPrefabs';

export type ThumbnailPreset = 'prop' | 'character';

interface QueueItem {
  key: string;
  renderFn: () => Promise<string | null>;
  resolve: (dataUrl: string | null) => void;
}

const THUMB_SIZE = 160;
const MAX_CACHE_ENTRIES = 420;

const thumbCache = new Map<string, string>();
const inflightMap = new Map<string, Promise<string | null>>();
const queue: QueueItem[] = [];
let processing = false;

let sharedRenderer: THREE.WebGLRenderer | null = null;
let sharedScene: THREE.Scene | null = null;
let sharedCamera: THREE.PerspectiveCamera | null = null;
let stageGroup: THREE.Group | null = null;

function ensureOffscreenRenderer(): {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  stage: THREE.Group;
} | null {
  if (typeof document === 'undefined') return null;
  if (!sharedRenderer) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = THUMB_SIZE;
      canvas.height = THUMB_SIZE;
      sharedRenderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      });
      sharedRenderer.setPixelRatio(1);
      sharedRenderer.setSize(THUMB_SIZE, THUMB_SIZE, false);
      sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
      sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      sharedRenderer.toneMappingExposure = 1.18;
      sharedRenderer.setClearColor(0x000000, 0);

      sharedScene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight(0xfff6e5, 0x2c3444, 1.35);
      const key = new THREE.DirectionalLight(0xfff1d6, 1.85);
      key.position.set(4.5, 7.5, 5.5);
      const rim = new THREE.DirectionalLight(0x93c5fd, 0.85);
      rim.position.set(-5.0, 3.5, -4.5);
      sharedScene.add(hemi, key, rim);

      stageGroup = new THREE.Group();
      sharedScene.add(stageGroup);

      sharedCamera = new THREE.PerspectiveCamera(34, 1, 0.05, 500);
    } catch {
      return null;
    }
  }
  return {
    renderer: sharedRenderer,
    scene: sharedScene!,
    camera: sharedCamera!,
    stage: stageGroup!,
  };
}

function cacheSet(key: string, dataUrl: string): void {
  if (thumbCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = thumbCache.keys().next().value;
    if (oldest) thumbCache.delete(oldest);
  }
  thumbCache.set(key, dataUrl);
}

function frameAndSnapshot(
  obj: THREE.Object3D,
  preset: ThumbnailPreset
): string | null {
  const ctx = ensureOffscreenRenderer();
  if (!ctx) return null;
  const { renderer, scene, camera, stage } = ctx;

  while (stage.children.length > 0) {
    const child = stage.children[0];
    stage.remove(child);
    disposeObjectSubtree(child);
  }

  stage.add(obj);
  obj.updateMatrixWorld(true);

  // Measure bounds
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) {
    stage.remove(obj);
    return null;
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  // Center horizontally and sit bottom at y=0
  obj.position.x -= center.x;
  obj.position.y -= box.min.y;
  obj.position.z -= center.z;
  obj.updateMatrixWorld(true);

  const normBox = new THREE.Box3().setFromObject(obj);
  const sphere = new THREE.Sphere();
  normBox.getBoundingSphere(sphere);
  const radius = Math.max(0.15, sphere.radius);
  const target = sphere.center.clone();

  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  const dist = (radius / Math.sin(fovRad / 2)) * (preset === 'character' ? 1.08 : 1.18);

  if (preset === 'character') {
    // Slightly front 3/4 view so character face & silhouette read clearly
    camera.position.set(
      target.x + dist * 0.34,
      target.y + radius * 0.24,
      target.z + dist * 0.92
    );
  } else {
    // Classic 3/4 isometric studio view
    camera.position.set(
      target.x + dist * 0.68,
      target.y + dist * 0.48,
      target.z + dist * 0.68
    );
  }
  camera.near = Math.max(0.01, dist * 0.02);
  camera.far = Math.max(100, dist * 12);
  camera.updateProjectionMatrix();
  camera.lookAt(target);

  renderer.render(scene, camera);
  let dataUrl: string | null = null;
  try {
    dataUrl = renderer.domElement.toDataURL('image/png');
  } catch {
    dataUrl = null;
  }

  stage.remove(obj);
  disposeObjectSubtree(obj);
  return dataUrl;
}

async function drainQueue(): Promise<void> {
  if (processing) return;
  processing = true;
  try {
    while (queue.length > 0) {
      const item = queue.shift()!;
      const existing = thumbCache.get(item.key);
      if (existing) {
        item.resolve(existing);
        continue;
      }
      try {
        const result = await item.renderFn();
        if (result) {
          cacheSet(item.key, result);
        }
        item.resolve(result);
      } catch {
        item.resolve(null);
      }
      // Yield a tiny tick so the main editor viewport stays buttery 60fps
      await new Promise<void>((r) => setTimeout(r, 8));
    }
  } finally {
    processing = false;
  }
}

export function getCachedModelThumbnail(
  url: string,
  preset: ThumbnailPreset = 'prop'
): string | null {
  return thumbCache.get(`model::${preset}::${url}`) ?? null;
}

export function invalidateThumbnailCache(url?: string): void {
  if (!url) {
    thumbCache.clear();
    return;
  }
  for (const key of Array.from(thumbCache.keys())) {
    if (key.includes(url)) {
      thumbCache.delete(key);
    }
  }
}

export function requestModelThumbnail(
  url: string,
  preset: ThumbnailPreset = 'prop'
): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  const key = `model::${preset}::${url}`;
  const cached = thumbCache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inflightMap.get(key);
  if (pending) return pending;

  const p = new Promise<string | null>((resolve) => {
    queue.push({
      key,
      renderFn: async () => {
        const { root } = await loadNativeModelAsset(url);
        root.traverse((obj) => {
          obj.visible = true;
          if (obj.userData?.isJyx2Outline) {
            obj.visible = false;
          }
        });
        await waitForPendingTextures(600);
        return frameAndSnapshot(root, preset);
      },
      resolve,
    });
    void drainQueue();
  }).finally(() => {
    inflightMap.delete(key);
  });

  inflightMap.set(key, p);
  return p;
}

export function requestModelStyleThumbnail(style: ModelStyle): Promise<string | null> {
  const key = `style::${style}`;
  const cached = thumbCache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inflightMap.get(key);
  if (pending) return pending;

  const p = new Promise<string | null>((resolve) => {
    queue.push({
      key,
      renderFn: async () => {
        const rig = createCharacterRig(style, 0x38bdf8);
        rig.ringMesh.visible = false;
        return frameAndSnapshot(rig.group, 'character');
      },
      resolve,
    });
    void drainQueue();
  }).finally(() => {
    inflightMap.delete(key);
  });

  inflightMap.set(key, p);
  return p;
}
