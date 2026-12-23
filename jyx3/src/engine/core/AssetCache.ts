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
import { isLocalModAssetPath, resolveModAssetUrlSync } from '../../assets/assetResolver';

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
// Scene GLBs are parsed per load. Track their textures before shader conversion
// drops maps or moves them to uniforms. Cached actors and weapons own their maps separately.
const sceneTextures = new WeakMap<THREE.Object3D, Set<THREE.Texture>>();
const textureOwners = new WeakMap<THREE.Texture, number>();
const textureKeys = new WeakMap<THREE.Texture, string>();

export function retainSceneTextures(owner: THREE.Object3D, textures: Iterable<THREE.Texture>): void {
  const retained = sceneTextures.get(owner) ?? new Set<THREE.Texture>();
  for (const tex of textures) {
    if (retained.has(tex)) continue;
    retained.add(tex);
    textureOwners.set(tex, (textureOwners.get(tex) ?? 0) + 1);
  }
  sceneTextures.set(owner, retained);
}

function releaseSceneTextures(owner: THREE.Object3D): void {
  const textures = sceneTextures.get(owner);
  if (!textures) return;
  sceneTextures.delete(owner);
  for (const tex of textures) {
    const count = (textureOwners.get(tex) ?? 1) - 1;
    if (count > 0) {
      textureOwners.set(tex, count);
      continue;
    }
    textureOwners.delete(tex);
    const key = textureKeys.get(tex);
    if (key && texCache.get(key) === tex) texCache.delete(key);
    tex.dispose();
  }
}

function registerSceneAssets(gltf: GLTF): GLTF {
  const parser = (
    gltf as unknown as {
      parser?: {
        associations?: Map<THREE.Object3D, { nodes?: number } | undefined>;
        json?: { nodes?: Array<{ name?: string }> };
      };
    }
  ).parser;
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  gltf.scene.traverse((obj) => {
    const assoc = parser?.associations?.get(obj);
    if (assoc?.nodes !== undefined) {
      const origName = parser?.json?.nodes?.[assoc.nodes]?.name;
      if (origName && origName !== obj.name) {
        obj.userData._jyx3OrigName = origName;
      }
    }
    const mat = (obj as THREE.Mesh).material;
    if (!mat) return;
    if (Array.isArray(mat)) mat.forEach((m) => materials.add(m));
    else materials.add(mat);
  });
  for (const mat of materials) {
    for (const field of Object.values(mat)) {
      if (field?.isTexture) textures.add(field);
    }
  }
  retainSceneTextures(gltf.scene, textures);
  return gltf;
}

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
  const resolved = await resolveAssetUrl(metaUrl);
  const url = withBasePath(resolved);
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
        if (!r.ok) {
          chestClipsPromise = null;
          return {} as ChestClipCatalog;
        }
        return r.json() as Promise<ChestClipCatalog>;
      })
      .catch(() => {
        chestClipsPromise = null;
        return {} as ChestClipCatalog;
      });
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

/** Relative `images[].uri` / `buffers[].uri` of a binary glTF (none for self-contained GLBs). */
export function readGlbExternalUris(buf: ArrayBuffer): string[] {
  if (buf.byteLength < 20) return [];
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== 0x46546c67) return []; // 'glTF'
  const jsonLen = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLen > buf.byteLength) return []; // 'JSON'
  try {
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen))) as {
      images?: Array<{ uri?: string }>;
      buffers?: Array<{ uri?: string }>;
    };
    const out = new Set<string>();
    for (const entry of [...(json.images ?? []), ...(json.buffers ?? [])]) {
      const uri = entry?.uri;
      if (uri && !/^(data:|blob:|[a-z][a-z0-9+.-]*:|\/)/i.test(uri)) out.add(uri);
    }
    return [...out];
  } catch {
    return [];
  }
}

/** `assets/scenes/x.glb` + `../tex/a.webp` → `assets/tex/a.webp`. */
export function joinModAssetPath(fromFile: string, relUri: string): string {
  const parts = fromFile.replace(/\\/g, '/').split(/[?#]/)[0].split('/');
  parts.pop();
  let decoded = relUri;
  try {
    decoded = decodeURIComponent(relUri);
  } catch {
    // keep the raw URI
  }
  for (const seg of decoded.replace(/\\/g, '/').split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Parses a GLB whose own URL resolved to a `blob:` / `data:` URL (MOD projects opened from a
 * granted folder or browser storage). Such URLs have no directory, so relative texture / buffer
 * URIs (`tex/abc.webp`) would 404 and the model would render untextured (white). Each URI is
 * resolved as a MOD asset path next to the GLB and fed to a dedicated loader.
 */
async function parseGlbWithModRelativeUris(
  buf: ArrayBuffer,
  logicalUrl: string,
  fallbackBase: string
): Promise<GLTF> {
  const uris = readGlbExternalUris(buf);
  if (uris.length === 0) return gltfLoader.parseAsync(buf, fallbackBase);
  const mapped = new Map<string, string>();
  await Promise.all(
    uris.map(async (uri) => {
      const resolvedUri = withBasePath(await resolveAssetUrl(joinModAssetPath(logicalUrl, uri)));
      mapped.set(uri, resolvedUri);
    })
  );
  const manager = new THREE.LoadingManager();
  manager.addHandler(/\.tga$/i, new TGALoader(manager));
  manager.setURLModifier((url) => mapped.get(url) ?? url);
  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader.parseAsync(buf, '');
}

function needsModRelativeUriMapping(logicalUrl: string, resolved: string): boolean {
  return isLocalModAssetPath(logicalUrl) && /^(blob:|data:)/i.test(resolved);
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
    return registerSceneAssets(await gltfLoader.loadAsync(resolved));
  }
  const buf = await fetchGlbBuffer(resolved);
  const basePath = THREE.LoaderUtils.extractUrlBase(resolved);
  if (needsModRelativeUriMapping(gltfUrl, resolved)) {
    return registerSceneAssets(await parseGlbWithModRelativeUris(buf, gltfUrl, basePath));
  }
  return registerSceneAssets(await gltfLoader.parseAsync(buf, basePath));
}

export function markSharedModelSubtree(root: THREE.Object3D): void {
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
      delete child.userData.jyx3EntityRefs;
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
      const gltfPromise =
        fmt === 'glb' && needsModRelativeUriMapping(url, resolved)
          ? fetchGlbBuffer(resolved).then((buf) =>
              parseGlbWithModRelativeUris(buf, url, THREE.LoaderUtils.extractUrlBase(resolved))
            )
          : gltfLoader.loadAsync(resolved);
      cached = gltfPromise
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
  const resolvedBase = withBasePath(
    isLocalModAssetPath(baseUrl) ? resolveModAssetUrlSync(baseUrl) : baseUrl
  );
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
  const resolvedUrl = withBasePath(isLocalModAssetPath(url) ? resolveModAssetUrlSync(url) : url);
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
    // Terrain blends also read a coarser footprint of these linear weights.
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
  } else {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.anisotropy = 16;
  }
  texCache.set(key, tex);
  textureKeys.set(tex, key);
  return tex;
}

export function disposeObjectSubtree(root: THREE.Object3D): void {
  const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Skeleton>();
  root.traverse((obj) => {
    releaseSceneTextures(obj);
    const mesh = obj as THREE.Mesh;
    if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    if (mesh instanceof THREE.SkinnedMesh && mesh.skeleton) resources.add(mesh.skeleton);
    if (mesh.geometry && !mesh.geometry.userData?._sharedCachedAsset) resources.add(mesh.geometry);
    if (!mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && !mat.userData?._sharedCachedMaterial) resources.add(mat);
    }
  });
  for (const resource of resources) resource.dispose();
}
