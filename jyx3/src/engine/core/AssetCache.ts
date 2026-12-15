import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ChestClipCatalog, Jyx2SceneMeta } from './types';

const loadingManager = new THREE.LoadingManager();
loadingManager.addHandler(/\.tga$/i, new TGALoader(loadingManager));

const gltfLoader = new GLTFLoader(loadingManager);
const fbxLoader = new FBXLoader(loadingManager);
const textureLoader = new THREE.TextureLoader(loadingManager);
const cubeLoader = new THREE.CubeTextureLoader(loadingManager);
let sharedKtx2Loader: KTX2Loader | null = null;
let meshoptBound = false;
try {
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  meshoptBound = true;
} catch {
  // Retried in initAssetLoaders when runtime is ready
}

/**
 * Binds hardware-accelerated KTX2 (ASTC/BC7) & Meshopt decoders once a WebGLRenderer exists.
 * Safe in Node/Vitest or headless environments without WebGL.
 */
export function initAssetLoaders(renderer: THREE.WebGLRenderer): void {
  if (!meshoptBound) {
    try {
      gltfLoader.setMeshoptDecoder(MeshoptDecoder);
      meshoptBound = true;
    } catch {
      // Fallback safely when WASM decoder is unavailable
    }
  }
  if (!sharedKtx2Loader) {
    try {
      sharedKtx2Loader = new KTX2Loader(loadingManager).setTranscoderPath('/basis/');
      sharedKtx2Loader.detectSupport(renderer);
      gltfLoader.setKTX2Loader(sharedKtx2Loader);
    } catch {
      sharedKtx2Loader = null;
    }
  }
}

const metaCache = new Map<string, Promise<Jyx2SceneMeta>>();
let chestClipsPromise: Promise<ChestClipCatalog> | null = null;
const sceneBufferCache = new Map<string, Promise<ArrayBuffer>>();
const modelCache = new Map<string, Promise<{ root: THREE.Object3D; animations: THREE.AnimationClip[] }>>();
const skyboxCache = new Map<string, THREE.CubeTexture>();
const texCache = new Map<string, THREE.Texture>();
const pendingTextures = new Set<Promise<void>>();

function trackTexturePromise(p: Promise<void>): void {
  pendingTextures.add(p);
  void p.finally(() => {
    pendingTextures.delete(p);
  });
}

export async function waitForPendingTextures(timeoutMs = 2200): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (let pass = 0; pass < 3; pass++) {
    if (pendingTextures.size === 0) break;
    const rem = deadline - Date.now();
    if (rem <= 0) break;
    await Promise.race([
      Promise.allSettled(Array.from(pendingTextures)),
      new Promise<void>((r) => setTimeout(r, rem)),
    ]);
  }
}

export async function waitAnimationFrames(count = 2): Promise<void> {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 16);
      }
    });
  }
}

export async function fetchSceneMeta(metaUrl: string): Promise<Jyx2SceneMeta> {
  let cached = metaCache.get(metaUrl);
  if (!cached) {
    cached = fetch(metaUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch scene meta ${metaUrl}: ${r.status}`);
        return r.json() as Promise<Jyx2SceneMeta>;
      })
      .catch((err) => {
        metaCache.delete(metaUrl);
        throw err;
      });
    metaCache.set(metaUrl, cached);
  }
  return cached;
}

export async function fetchChestClips(): Promise<ChestClipCatalog> {
  if (!chestClipsPromise) {
    chestClipsPromise = fetch('/assets/jyx2-3d/chest-clips.json')
      .then((r) => {
        if (!r.ok) return {} as ChestClipCatalog;
        return r.json() as Promise<ChestClipCatalog>;
      })
      .catch(() => ({} as ChestClipCatalog));
  }
  return chestClipsPromise;
}

async function fetchGlbBuffer(gltfUrl: string): Promise<ArrayBuffer> {
  let cached = sceneBufferCache.get(gltfUrl);
  if (!cached) {
    if (sceneBufferCache.size > 4) {
      const oldestKey = sceneBufferCache.keys().next().value;
      if (oldestKey) sceneBufferCache.delete(oldestKey);
    }
    cached = fetch(gltfUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch scene GLB ${gltfUrl}: ${r.status}`);
        return r.arrayBuffer();
      })
      .catch((err) => {
        sceneBufferCache.delete(gltfUrl);
        throw err;
      });
    sceneBufferCache.set(gltfUrl, cached);
  }
  return cached;
}

export async function loadSceneGlb(gltfUrl: string): Promise<GLTF> {
  const buf = await fetchGlbBuffer(gltfUrl);
  if (MeshoptDecoder?.ready) {
    await MeshoptDecoder.ready.catch(() => {});
  }
  if (!meshoptBound) {
    try {
      gltfLoader.setMeshoptDecoder(MeshoptDecoder);
      meshoptBound = true;
    } catch {
      // Safe fallback
    }
  }
  return new Promise<GLTF>((resolve, reject) => {
    gltfLoader.parse(buf, '', resolve, reject);
  });
}

/**
 * Loads any character or prop model natively via Three.js GLTFLoader or FBXLoader
 * (including embedded TGA textures via LoadingManager).
 */
export async function loadNativeModelAsset(
  url: string
): Promise<{ root: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  let cached = modelCache.get(url);
  if (!cached) {
    if (/\.fbx(\?|$)/i.test(url)) {
      cached = fbxLoader
        .loadAsync(url)
        .then((group) => ({
          root: group,
          animations: group.animations ?? [],
        }))
        .catch((err) => {
          modelCache.delete(url);
          throw err;
        });
    } else {
      cached = (async () => {
        if (MeshoptDecoder?.ready) {
          await MeshoptDecoder.ready.catch(() => {});
        }
        if (!meshoptBound) {
          try {
            gltfLoader.setMeshoptDecoder(MeshoptDecoder);
            meshoptBound = true;
          } catch {
            // Safe fallback
          }
        }
        const gltf = await gltfLoader.loadAsync(url);
        return {
          root: gltf.scene,
          animations: gltf.animations ?? [],
        };
      })().catch((err) => {
        modelCache.delete(url);
        throw err;
      });
    }
    modelCache.set(url, cached);
  }
  const loaded = await cached;
  return {
    root: SkeletonUtils.clone(loaded.root),
    animations: loaded.animations,
  };
}

export function loadSkyboxCubemap(baseUrl: string): THREE.CubeTexture {
  const existing = skyboxCache.get(baseUrl);
  if (existing) return existing;
  let settle: (() => void) | undefined;
  const p = new Promise<void>((resolve) => {
    settle = resolve;
  });
  trackTexturePromise(p);
  const done = () => settle?.();
  const tex = cubeLoader.load(
    [
      `${baseUrl}/px.jpg`,
      `${baseUrl}/nx.jpg`,
      `${baseUrl}/py.jpg`,
      `${baseUrl}/ny.jpg`,
      `${baseUrl}/pz.jpg`,
      `${baseUrl}/nz.jpg`,
    ],
    done,
    undefined,
    done
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  skyboxCache.set(baseUrl, tex);
  return tex;
}

export function loadCachedTexture(
  url: string,
  opts: { isControlMap?: boolean; repeat?: boolean } = {}
): THREE.Texture {
  const key = `${opts.isControlMap ? 'ctrl' : 'srgb'}:${opts.repeat ? 'r' : 'c'}:${url}`;
  const cached = texCache.get(key);
  if (cached) return cached;

  let settle: (() => void) | undefined;
  const p = new Promise<void>((resolve) => {
    settle = resolve;
  });
  trackTexturePromise(p);
  const done = () => settle?.();
  const tex = textureLoader.load(url, done, undefined, done);
  if (tex.image) {
    done();
  }
  tex.flipY = false;
  if (opts.isControlMap) {
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
  } else {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.anisotropy = 16;
  }
  texCache.set(key, tex);
  return tex;
}

export function disposeObjectSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    if (m.material) {
      if (Array.isArray(m.material)) {
        m.material.forEach((mt) => mt.dispose());
      } else {
        m.material.dispose();
      }
    }
  });
}
