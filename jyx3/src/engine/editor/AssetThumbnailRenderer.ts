import * as THREE from 'three';
import { registerAssetCacheInvalidator } from '../../assets/assetResolver';
import type { ModelStyle } from '../../core/schema/modSchema';
import type { Jyx2VfxPrefabDef } from '../../core/vfx/jyx2VfxTypes';
import {
  getCachedJyx2VfxPrefab,
  Jyx2VfxRuntime,
  loadJyx2VfxCatalog,
  preloadJyx2VfxPrefabAssets,
} from '../battle/Jyx2VfxPlayer';
import {
  disposeObjectSubtree,
  loadNativeModelAsset,
  waitForPendingTextures,
} from '../core/AssetCache';
import { createCharacterRig } from '../pipeline/WuxiaPrefabs';

export type ThumbnailPreset = 'prop' | 'character';

interface QueueItem {
  key: string;
  gen: number;
  renderFn: () => Promise<string | null>;
  resolve: (dataUrl: string | null) => void;
}

const THUMB_SIZE = 160;
const MAX_CACHE_ENTRIES = 420;

const thumbCache = new Map<string, string>();
const inflightMap = new Map<string, Promise<string | null>>();
const queue: QueueItem[] = [];
let processing = false;
let cacheGeneration = 0;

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
        if (result && item.gen === cacheGeneration) {
          cacheSet(item.key, result);
        }
        item.resolve(item.gen === cacheGeneration ? result : null);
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

function thumbKeyMatchesUrl(key: string, rawUrl: string, normUrl: string): boolean {
  if (key.includes(rawUrl) || key.includes(normUrl)) return true;
  try {
    const decoded = decodeURIComponent(key);
    if (decoded.includes(rawUrl) || decoded.includes(normUrl)) return true;
  } catch {
    // ignore malformed URI sequences
  }
  return false;
}

export function invalidateThumbnailCache(url?: string): void {
  cacheGeneration++;
  if (!url) {
    thumbCache.clear();
    inflightMap.clear();
    for (const item of queue.splice(0, queue.length)) {
      item.resolve(null);
    }
    return;
  }
  const norm = url.trim().split(/[?#]/)[0].replace(/\\/g, '/').replace(/^\.\//, '');
  for (const key of Array.from(thumbCache.keys())) {
    if (thumbKeyMatchesUrl(key, url, norm)) {
      thumbCache.delete(key);
    }
  }
  for (const key of Array.from(inflightMap.keys())) {
    if (thumbKeyMatchesUrl(key, url, norm)) {
      inflightMap.delete(key);
    }
  }
  for (let i = queue.length - 1; i >= 0; i--) {
    if (thumbKeyMatchesUrl(queue[i].key, url, norm)) {
      const [removed] = queue.splice(i, 1);
      removed.resolve(null);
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

  const gen = cacheGeneration;
  const p = new Promise<string | null>((resolve) => {
    queue.push({
      key,
      gen,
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
    if (inflightMap.get(key) === p) {
      inflightMap.delete(key);
    }
  });

  inflightMap.set(key, p);
  return p;
}

registerAssetCacheInvalidator(invalidateThumbnailCache);

export function requestModelStyleThumbnail(style: ModelStyle): Promise<string | null> {
  if (style === 'none') return Promise.resolve(null);
  const key = `style::${style}`;
  const cached = thumbCache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inflightMap.get(key);
  if (pending) return pending;

  const gen = cacheGeneration;
  const p = new Promise<string | null>((resolve) => {
    queue.push({
      key,
      gen,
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

registerAssetCacheInvalidator(invalidateThumbnailCache);

// ============================================================================
// Battle VFX Typical Peak-Frame Thumbnail Renderer (Shared Offscreen Context)
// ============================================================================

export function getCachedVfxThumbnail(prefabId: string): string | null {
  return thumbCache.get(`vfx::${prefabId}`) ?? null;
}

function estimateVfxCameraFraming(def: Jyx2VfxPrefabDef): {
  target: THREE.Vector3;
  dist: number;
  yaw: number;
  pitch: number;
} {
  const hasDragon = Boolean(def.meshes?.some((m) => m.isDragon));
  if (hasDragon) {
    return {
      target: new THREE.Vector3(0, 1.35, 0.35),
      dist: 7.4,
      yaw: 0.62,
      pitch: 0.32,
    };
  }
  const hasFlipbook = Boolean(def.flipbooks && def.flipbooks.length > 0);
  if (hasFlipbook) {
    return {
      target: new THREE.Vector3(0, 1.05, 0),
      dist: 6.2,
      yaw: 0.5,
      pitch: 0.34,
    };
  }

  let maxExtent = 0.9;
  let maxY = 0.55;
  for (const em of def.emitters ?? []) {
    const rawSz = Math.max(em.startSize[0], em.startSize[1]);
    // Ignore giant point flash overlays when sizing camera
    const isOversizedGlow =
      em.renderMode !== 4 &&
      rawSz >= 10 &&
      Boolean(em.material.mainTexUrl?.toLowerCase().includes('point'));
    if (isOversizedGlow) continue;
    const shapeR = em.shape?.radius ?? 0;
    const localR = Math.hypot(em.localPos[0], em.localPos[2]);
    const cappedSz = Math.min(rawSz, 4.5);
    const est = localR + shapeR * 0.85 + cappedSz * 0.58;
    if (est > maxExtent) maxExtent = est;
    const yTop = em.localPos[1] + cappedSz * 0.45;
    if (yTop > maxY) maxY = yTop;
  }
  for (const mo of def.meshes ?? []) {
    const sc = Math.max(Math.abs(mo.localScale[0]), Math.abs(mo.localScale[1]), Math.abs(mo.localScale[2]));
    maxExtent = Math.max(maxExtent, Math.min(4.8, sc * 1.4));
  }

  const radius = Math.max(1.05, Math.min(4.6, maxExtent));
  return {
    target: new THREE.Vector3(0, Math.max(0.35, Math.min(1.45, maxY * 0.55)), 0),
    dist: radius * 2.15,
    yaw: 0.55,
    pitch: 0.42,
  };
}

function scoreRenderedVfxFrame(gl: WebGLRenderingContext | WebGL2RenderingContext, size: number): number {
  const buf = new Uint8Array(size * size * 4);
  try {
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  } catch {
    return 0;
  }
  // Background is #090b10 -> rgb(9, 11, 16)
  const bgR = 9;
  const bgG = 11;
  const bgB = 16;
  let litSamples = 0;
  let energySum = 0;
  let totalSamples = 0;
  const stride = 4; // 40x40 = 1600 samples
  for (let y = 0; y < size; y += stride) {
    for (let x = 0; x < size; x += stride) {
      totalSamples++;
      const idx = (y * size + x) * 4;
      const dr = Math.max(0, buf[idx] - bgR);
      const dg = Math.max(0, buf[idx + 1] - bgG);
      const db = Math.max(0, buf[idx + 2] - bgB);
      const lum = (dr * 0.299 + dg * 0.587 + db * 0.114) / 255;
      if (lum > 0.045) {
        litSamples++;
        energySum += Math.min(1, lum * 1.35);
      }
    }
  }
  if (totalSamples === 0 || litSamples === 0) return 0;
  const coverage = litSamples / totalSamples;
  // Reward rich coverage up to ~48% while gently penalizing blown-out full-screen whiteout
  const coverageFactor = coverage <= 0.55 ? coverage : Math.max(0.15, 0.55 - (coverage - 0.55) * 0.6);
  const avgIntensity = energySum / litSamples;
  return coverageFactor * 0.65 + avgIntensity * Math.min(0.45, coverage) * 1.1;
}

function buildCandidateSampleTimes(def: Jyx2VfxPrefabDef): number[] {
  const hasDragon = Boolean(def.meshes?.some((m) => m.isDragon));
  if (hasDragon) {
    return [0.35, 0.55, 0.78];
  }
  const hasFlipbook = Boolean(def.flipbooks && def.flipbooks.length > 0);
  if (hasFlipbook) {
    const fb = def.flipbooks![0];
    const fbDur = fb.frameCount / Math.max(1, fb.fps || 24);
    return [fbDur * 0.2, fbDur * 0.34, fbDur * 0.5];
  }

  let minDelay = Number.POSITIVE_INFINITY;
  for (const em of def.emitters ?? []) {
    const baseDelay = em.startDelay[0] ?? 0;
    if (em.bursts.length > 0) {
      for (const b of em.bursts) {
        minDelay = Math.min(minDelay, baseDelay + (b.time ?? 0));
      }
    } else if (em.rateOverTime > 0) {
      minDelay = Math.min(minDelay, baseDelay);
    }
  }
  if (!Number.isFinite(minDelay)) minDelay = 0;
  const dur = Math.max(0.5, Math.min(3.5, def.duration || 1.5));
  const candidates = [
    minDelay + 0.06,
    minDelay + 0.14,
    minDelay + Math.max(0.26, dur * 0.25),
    minDelay + Math.max(0.46, dur * 0.44),
    minDelay + Math.max(0.75, dur * 0.66),
  ];
  // Deduplicate and sort ascending, capping total sim time to 1.8s
  const sorted: number[] = [];
  for (const t of candidates) {
    const clamped = Math.min(1.8, Math.max(0.05, t));
    if (sorted.length === 0 || clamped - sorted[sorted.length - 1] >= 0.05) {
      sorted.push(clamped);
    }
  }
  return sorted;
}

async function renderVfxTypicalFrame(prefabId: string): Promise<string | null> {
  const ctx = ensureOffscreenRenderer();
  if (!ctx) return null;
  await loadJyx2VfxCatalog();
  const def = getCachedJyx2VfxPrefab(prefabId);
  if (!def) return null;

  await preloadJyx2VfxPrefabAssets(def);

  const { renderer, scene, camera, stage } = ctx;
  while (stage.children.length > 0) {
    const child = stage.children[0];
    stage.remove(child);
    disposeObjectSubtree(child);
  }

  const host = new THREE.Group();
  stage.add(host);
  const vfx = new Jyx2VfxRuntime(host);

  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();

  try {
    // Dark slate backdrop so additive glowing VFX retain full saturation & contrast
    renderer.setClearColor(0x090b10, 1);

    const framing = estimateVfxCameraFraming(def);
    camera.fov = 40;
    camera.aspect = 1;
    camera.near = 0.08;
    camera.far = 160;
    const cp = Math.cos(framing.pitch);
    camera.position.set(
      framing.target.x + Math.sin(framing.yaw) * cp * framing.dist,
      framing.target.y + Math.sin(framing.pitch) * framing.dist,
      framing.target.z + Math.cos(framing.yaw) * cp * framing.dist
    );
    camera.updateProjectionMatrix();
    camera.lookAt(framing.target);

    vfx.spawn(prefabId, new THREE.Vector3(0, 0.2, 0), {
      fromWorld: new THREE.Vector3(-2.5, 0.2, 0),
      rotY: Math.PI / 2,
      scale: 1,
    });
    // Flush microtasks so cached async mesh/dragon promises attach before stepping
    await Promise.resolve();
    await Promise.resolve();

    const sampleTimes = buildCandidateSampleTimes(def);
    const gl = renderer.getContext();
    const stepDt = 1 / 30;
    let simTime = 0;
    let bestScore = -1;
    let bestDataUrl: string | null = null;

    for (const targetTime of sampleTimes) {
      while (simTime < targetTime - 1e-4) {
        const dt = Math.min(stepDt, targetTime - simTime);
        vfx.update(dt, camera);
        simTime += dt;
      }
      renderer.render(scene, camera);
      const score = scoreRenderedVfxFrame(gl, THUMB_SIZE);
      if (score > bestScore || !bestDataUrl) {
        try {
          const url = renderer.domElement.toDataURL('image/png');
          bestScore = score;
          bestDataUrl = url;
        } catch {
          // ignore
        }
      }
    }

    return bestDataUrl;
  } finally {
    vfx.clear();
    stage.remove(host);
    disposeObjectSubtree(host);
    camera.fov = 34;
    camera.updateProjectionMatrix();
    renderer.setClearColor(prevClearColor, prevClearAlpha);
  }
}

export function requestVfxThumbnail(prefabId: string): Promise<string | null> {
  if (!prefabId) return Promise.resolve(null);
  const key = `vfx::${prefabId}`;
  const cached = thumbCache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inflightMap.get(key);
  if (pending) return pending;

  const gen = cacheGeneration;
  const p = new Promise<string | null>((resolve) => {
    queue.push({
      key,
      gen,
      renderFn: () => renderVfxTypicalFrame(prefabId),
      resolve,
    });
    void drainQueue();
  }).finally(() => {
    if (inflightMap.get(key) === p) {
      inflightMap.delete(key);
    }
  });

  inflightMap.set(key, p);
  return p;
}

registerAssetCacheInvalidator(invalidateThumbnailCache);
