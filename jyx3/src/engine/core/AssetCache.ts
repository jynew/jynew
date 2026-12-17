import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ChestClipCatalog, Jyx2SceneMeta } from './types';
import {
  indexGlbNodePaths,
  resolveIndexedGlbNode,
  type IndexedGlbNodes,
} from './glbNodeIndex';
import { withBasePath } from '../../platform/basePath';

const loadingManager = new THREE.LoadingManager();
loadingManager.addHandler(/\.tga$/i, new TGALoader(loadingManager));

const gltfLoader = new GLTFLoader(loadingManager);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const fbxLoader = new FBXLoader(loadingManager);
const objLoader = new OBJLoader(loadingManager);
const textureLoader = new THREE.TextureLoader(loadingManager);
const cubeLoader = new THREE.CubeTextureLoader(loadingManager);

export type ModAssetUrlResolver = (rawUrl: string) => Promise<string>;
let activeAssetUrlResolver: ModAssetUrlResolver | null = null;

export function setModAssetUrlResolver(resolver: ModAssetUrlResolver | null): void {
  activeAssetUrlResolver = resolver;
}

export async function resolveAssetUrl(rawUrl: string): Promise<string> {
  if (!rawUrl || !activeAssetUrlResolver) return rawUrl;
  return activeAssetUrlResolver(rawUrl);
}

export function detectModelFormat(
  originalUrl: string,
  resolvedUrl = originalUrl
): 'fbx' | 'obj' | 'gltf' | 'glb' {
  const candidates = [originalUrl, resolvedUrl];
  for (const cand of candidates) {
    const clean = (cand || '').split(/[?#]/)[0].trim().toLowerCase();
    if (clean.endsWith('.fbx')) return 'fbx';
    if (clean.endsWith('.obj')) return 'obj';
    if (clean.endsWith('.gltf')) return 'gltf';
    if (clean.endsWith('.glb')) return 'glb';
  }
  return 'glb';
}

export function invalidateModelAssetCache(url?: string): void {
  if (!url) {
    modelCache.clear();
    sceneBufferCache.clear();
    prefabSourceSceneCache.clear();
    return;
  }
  const encoded = encodeURIComponent(url);
  for (const key of Array.from(modelCache.keys())) {
    if (key === url || key.startsWith(`${url}::`)) {
      modelCache.delete(key);
    }
  }
  for (const key of Array.from(sceneBufferCache.keys())) {
    if (
      key === url ||
      key.includes(url) ||
      key.includes(encoded) ||
      key.startsWith('blob:')
    ) {
      sceneBufferCache.delete(key);
    }
  }
  for (const key of Array.from(prefabSourceSceneCache.keys())) {
    if (key === url || key.includes(url) || key.includes(encoded)) {
      prefabSourceSceneCache.delete(key);
    }
  }
}

const metaCache = new Map<string, Promise<Jyx2SceneMeta>>();
let chestClipsPromise: Promise<ChestClipCatalog> | null = null;
const sceneBufferCache = new Map<string, Promise<ArrayBuffer>>();
const prefabSourceSceneCache = new Map<
  string,
  Promise<{ root: THREE.Object3D } & IndexedGlbNodes>
>();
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
  const url = withBasePath(metaUrl);
  let cached = metaCache.get(url);
  if (!cached) {
    cached = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch scene meta ${url}: ${r.status}`);
        return r.json() as Promise<Jyx2SceneMeta>;
      })
      .catch((err) => {
        metaCache.delete(url);
        throw err;
      });
    metaCache.set(url, cached);
  }
  return cached;
}

export async function fetchChestClips(): Promise<ChestClipCatalog> {
  if (!chestClipsPromise) {
    chestClipsPromise = fetch(withBasePath('/assets/jyx2-3d/chest-clips.json'))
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
  const resolved = withBasePath(await resolveAssetUrl(gltfUrl));
  const fmt = detectModelFormat(gltfUrl, resolved);
  if (fmt === 'fbx' || fmt === 'obj') {
    const asset = await loadNativeModelAsset(gltfUrl);
    const sceneGroup = new THREE.Group();
    sceneGroup.add(asset.root);
    return {
      scene: sceneGroup,
      scenes: [sceneGroup],
      animations: asset.animations,
      cameras: [],
      asset: {},
      parser: {} as GLTF['parser'],
      userData: {},
    };
  }
  if (fmt === 'gltf') {
    return gltfLoader.loadAsync(resolved);
  }
  const buf = await fetchGlbBuffer(resolved);
  const basePath = THREE.LoaderUtils.extractUrlBase(resolved);
  return new Promise<GLTF>((resolve, reject) => {
    gltfLoader.parse(buf, basePath, resolve, reject);
  });
}

function markSharedModelSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.userData._sharedCachedAsset = true;
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m) m.userData._sharedCachedMaterial = true;
      }
    }
  });
}

export function parseNodeFragmentUrl(url: string): { baseUrl: string; nodePath: string | null } {
  const idx = url.indexOf('#node=');
  if (idx < 0) return { baseUrl: url, nodePath: null };
  const baseUrl = url.slice(0, idx);
  const encoded = url.slice(idx + '#node='.length);
  try {
    return { baseUrl, nodePath: decodeURIComponent(encoded) };
  } catch {
    return { baseUrl, nodePath: encoded };
  }
}

async function getIndexedPrefabSourceScene(
  baseUrl: string
): Promise<{ root: THREE.Object3D } & IndexedGlbNodes> {
  let cached = prefabSourceSceneCache.get(baseUrl);
  if (!cached) {
    if (prefabSourceSceneCache.size >= 6) {
      const oldestKey = prefabSourceSceneCache.keys().next().value;
      if (oldestKey) prefabSourceSceneCache.delete(oldestKey);
    }
    cached = loadSceneGlb(baseUrl)
      .then((gltf) => {
        const indexed = indexGlbNodePaths(gltf.scene);
        gltf.scene.updateMatrixWorld(true);
        return { root: gltf.scene, ...indexed };
      })
      .catch((err) => {
        prefabSourceSceneCache.delete(baseUrl);
        throw err;
      });
    prefabSourceSceneCache.set(baseUrl, cached);
  }
  return cached;
}

function buildNormalizedPrefabFromSourceNode(sourceNode: THREE.Object3D): THREE.Group {
  sourceNode.updateWorldMatrix(true, true);
  const wPos = new THREE.Vector3();
  const wQuat = new THREE.Quaternion();
  const wScale = new THREE.Vector3();
  sourceNode.matrixWorld.decompose(wPos, wQuat, wScale);

  const clone = SkeletonUtils.clone(sourceNode);
  clone.position.set(0, 0, 0);
  clone.quaternion.copy(wQuat);
  clone.scale.copy(wScale);
  clone.visible = true;
  clone.traverse((child) => {
    child.visible = true;
    if (child.userData) {
      delete child.userData._jyx2HiddenRoot;
      delete child.userData._jyx3NodePath;
      delete child.userData._jyx3RawPath;
      delete child.userData.jyx3EntityRef;
    }
  });

  const pivot = new THREE.Group();
  pivot.name = sourceNode.name || 'ScenePrefab';
  pivot.add(clone);
  pivot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(pivot);
  if (!box.isEmpty()) {
    const center = new THREE.Vector3();
    box.getCenter(center);
    clone.position.set(-center.x, -box.min.y, -center.z);
    pivot.updateMatrixWorld(true);
  }
  return pivot;
}

/**
 * Loads any character or prop model natively via Three.js GLTFLoader, FBXLoader, or OBJLoader
 * (including `#node=<nodePath>` sub-object prefabs from scene GLBs and local MOD project assets).
 */
export async function loadNativeModelAsset(
  url: string
): Promise<{ root: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  const { baseUrl, nodePath } = parseNodeFragmentUrl(url);
  if (nodePath) {
    const resolvedBase = await resolveAssetUrl(baseUrl);
    const cacheKey = `${baseUrl}#node=${nodePath}::${resolvedBase}`;
    let cached = modelCache.get(cacheKey);
    if (!cached) {
      cached = getIndexedPrefabSourceScene(baseUrl)
        .then((sceneData) => {
          const node = resolveIndexedGlbNode(sceneData, nodePath);
          if (!node) {
            throw new Error(`场景内未找到预设节点: ${nodePath}`);
          }
          return {
            root: buildNormalizedPrefabFromSourceNode(node),
            animations: [] as THREE.AnimationClip[],
          };
        })
        .catch((err) => {
          modelCache.delete(cacheKey);
          throw err;
        });
      modelCache.set(cacheKey, cached);
    }
    const loaded = await cached;
    markSharedModelSubtree(loaded.root);
    return {
      root: SkeletonUtils.clone(loaded.root),
      animations: loaded.animations,
    };
  }

  const resolved = withBasePath(await resolveAssetUrl(url));
  const cacheKey = `${url}::${resolved}`;
  let cached = modelCache.get(cacheKey);
  if (!cached) {
    const fmt = detectModelFormat(url, resolved);
    if (fmt === 'fbx') {
      cached = fbxLoader
        .loadAsync(resolved)
        .then((group) => ({
          root: group,
          animations: group.animations ?? [],
        }))
        .catch((err) => {
          modelCache.delete(cacheKey);
          throw err;
        });
    } else if (fmt === 'obj') {
      cached = objLoader
        .loadAsync(resolved)
        .then((group) => ({
          root: group,
          animations: [],
        }))
        .catch((err) => {
          modelCache.delete(cacheKey);
          throw err;
        });
    } else {
      cached = gltfLoader
        .loadAsync(resolved)
        .then((gltf) => ({
          root: gltf.scene,
          animations: gltf.animations ?? [],
        }))
        .catch((err) => {
          modelCache.delete(cacheKey);
          throw err;
        });
    }
    modelCache.set(cacheKey, cached);
  }
  const loaded = await cached;
  markSharedModelSubtree(loaded.root);
  return {
    root: SkeletonUtils.clone(loaded.root),
    animations: loaded.animations,
  };
}

export function loadSkyboxCubemap(baseUrl: string): THREE.CubeTexture {
  const resolvedBase = withBasePath(baseUrl);
  const existing = skyboxCache.get(resolvedBase);
  if (existing) return existing;
  let settle: (() => void) | undefined;
  const p = new Promise<void>((resolve) => {
    settle = resolve;
  });
  trackTexturePromise(p);
  const done = () => settle?.();
  const tex = cubeLoader.load(
    [
      `${resolvedBase}/px.jpg`,
      `${resolvedBase}/nx.jpg`,
      `${resolvedBase}/py.jpg`,
      `${resolvedBase}/ny.jpg`,
      `${resolvedBase}/pz.jpg`,
      `${resolvedBase}/nz.jpg`,
    ],
    done,
    undefined,
    done
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  skyboxCache.set(resolvedBase, tex);
  return tex;
}

export function loadCachedTexture(
  url: string,
  opts: { isControlMap?: boolean; repeat?: boolean } = {}
): THREE.Texture {
  const resolvedUrl = withBasePath(url);
  const key = `${opts.isControlMap ? 'ctrl' : 'srgb'}:${opts.repeat ? 'r' : 'c'}:${resolvedUrl}`;
  const cached = texCache.get(key);
  if (cached) return cached;

  let settle: (() => void) | undefined;
  const p = new Promise<void>((resolve) => {
    settle = resolve;
  });
  trackTexturePromise(p);
  const done = () => settle?.();
  const tex = textureLoader.load(resolvedUrl, done, undefined, done);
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
    if (m.geometry && !m.geometry.userData?._sharedCachedAsset) {
      m.geometry.dispose();
    }
    if (m.material) {
      if (Array.isArray(m.material)) {
        m.material.forEach((mt) => {
          if (mt && !mt.userData?._sharedCachedMaterial) {
            mt.dispose();
          }
        });
      } else if (!m.material.userData?._sharedCachedMaterial) {
        m.material.dispose();
      }
    }
  });
}
