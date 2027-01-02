import * as THREE from 'three';
import { detectMobileBrowser } from './graphicsQuality';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SharedSceneResources } from './SharedSceneResources';
import type { ChestClipCatalog, Jyx2SceneMeta } from './types';
import {
  indexGlbNodePaths,
  resolveIndexedGlbNode,
  type IndexedGlbNodes,
} from './glbNodeIndex';
import { withBasePath } from '../../platform/basePath';
import { fetchWithRetry } from '../../platform/resilientFetch';
import {
  isLocalModAssetPath,
  registerAssetCacheInvalidator,
  registerModAssetUrlResolverTarget,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../../assets/assetResolver';

const MOBILE_ASSETS = detectMobileBrowser();
const MAX_CONCURRENT_MODEL_FETCHES = MOBILE_ASSETS ? 6 : 12;
let activeModelFetches = 0;
const modelFetchWaiters: Array<() => void> = [];

async function withModelFetchSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeModelFetches >= MAX_CONCURRENT_MODEL_FETCHES) {
    await new Promise<void>((resolve) => modelFetchWaiters.push(resolve));
  }
  activeModelFetches++;
  try {
    return await task();
  } finally {
    activeModelFetches = Math.max(0, activeModelFetches - 1);
    const next = modelFetchWaiters.shift();
    if (next) next();
  }
}

export interface SceneTextureFailure {
  uri: string;
  url: string;
  reason: string;
}

export interface SceneTextureReport {
  total: number;
  failed: number;
  terrainFailed: number;
  failedSamples: SceneTextureFailure[];
}

export function normalizeAssetUrl(rawUrl: string): string {
  if (!rawUrl || /^(blob:|data:)/i.test(rawUrl)) return rawUrl;
  const collapsePath = (pathname: string): string => {
    const isAbs = pathname.startsWith('/');
    const trailing = pathname.endsWith('/') && pathname.length > 1;
    const out: string[] = [];
    for (const seg of pathname.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
        else if (!isAbs) out.push(seg);
        continue;
      }
      out.push(seg);
    }
    return `${isAbs ? '/' : ''}${out.join('/')}${trailing ? '/' : ''}` || (isAbs ? '/' : '');
  };
  if (/^https?:\/\//i.test(rawUrl)) {
    try {
      const u = new URL(rawUrl);
      u.pathname = collapsePath(u.pathname);
      return u.href;
    } catch {
      return rawUrl;
    }
  }
  const match = rawUrl.match(/^([^?#]*)([?#].*)?$/);
  const pathPart = match?.[1] ?? rawUrl;
  const suffix = match?.[2] ?? '';
  if (pathPart.startsWith('/')) {
    return `${collapsePath(pathPart)}${suffix}`;
  }
  return rawUrl;
}

const parserTextureReports = new WeakMap<object, SceneTextureReport>();

export function getGltfTextureReport(gltf: GLTF | null | undefined): SceneTextureReport | undefined {
  if (!gltf) return undefined;
  const direct = gltf.userData?._jyx3TextureReport as SceneTextureReport | undefined;
  if (direct) return direct;
  if (gltf.parser) return parserTextureReports.get(gltf.parser as object);
  return undefined;
}

async function probeAssetFailureReason(url: string, fallbackErr: unknown): Promise<string> {
  const errMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr ?? 'Load failed');
  if (!url || /^(blob:|data:)/i.test(url) || typeof fetch !== 'function') {
    return errMsg;
  }
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
    try {
      const resp = await fetch(url, { method: 'HEAD', cache: 'no-store', signal: ctrl?.signal });
      const errHeader = resp.headers.get('X-Jyx3-Error');
      if (!resp.ok) {
        return errHeader ? `HTTP ${resp.status} (${errHeader})` : `HTTP ${resp.status}`;
      }
      return errMsg || 'Image decode failed';
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return errMsg;
  }
}

function appendBustParam(url: string): string {
  if (!url || /^(blob:|data:)/i.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}_jyx3_r=1`;
}

/**
 * Wraps `parser.loadImageSource` on a GLTFLoader (registered AFTER `SharedSceneResources` so
 * shared mesh/texture URI matching stays intact):
 * - Counts total unique image sources and failures per parsed GLTF.
 * - Retries failed images via `TextureLoader` (HTMLImageElement decode path), bypassing
 *   WebView2/GPU `createImageBitmap` bugs and transient disk/network hiccups.
 * - Probes HTTP status / `X-Jyx3-Error` for the first few unrecoverable failures.
 */
export function attachResilientTexturePlugin(loader: GLTFLoader): void {
  loader.register((parser) => {
    const report: SceneTextureReport = {
      total: 0,
      failed: 0,
      terrainFailed: 0,
      failedSamples: [],
    };
    const countedSources = new Set<number>();
    parserTextureReports.set(parser as object, report);

    const innerLoad = parser.loadImageSource.bind(parser);
    parser.loadImageSource = (sourceIndex: number, imgLoader: THREE.Loader) => {
      if (!countedSources.has(sourceIndex)) {
        countedSources.add(sourceIndex);
        report.total++;
      }
      return Promise.resolve().then(() => innerLoad(sourceIndex, imgLoader)).catch(async (firstErr: unknown) => {
        const sourceDef = parser.json.images?.[sourceIndex] as
          | { uri?: string; bufferView?: number; mimeType?: string }
          | undefined;
        const manager = parser.options.manager ?? loadingManager;
        const fallbackLoader = new THREE.TextureLoader(manager);
        const logicalUri = sourceDef?.uri ?? `bufferView:${sourceDef?.bufferView ?? sourceIndex}`;
        let resolvedUrl = '';
        let retryErr: unknown = firstErr;

        if (sourceDef?.bufferView !== undefined) {
          let objectUrl = '';
          try {
            const bufferView = (await parser.getDependency('bufferView', sourceDef.bufferView)) as ArrayBuffer;
            const blob = new Blob([bufferView], { type: sourceDef.mimeType || 'image/webp' });
            objectUrl = URL.createObjectURL(blob);
            resolvedUrl = objectUrl;
            const tex = await fallbackLoader.loadAsync(objectUrl);
            tex.userData.mimeType = sourceDef.mimeType;
            return tex;
          } catch (err) {
            retryErr = err;
          } finally {
            if (objectUrl) {
              try {
                URL.revokeObjectURL(objectUrl);
              } catch {
                // ignore
              }
            }
          }
        } else if (sourceDef?.uri) {
          const rawResolved = THREE.LoaderUtils.resolveURL(sourceDef.uri, parser.options.path);
          const modified = manager.resolveURL ? manager.resolveURL(rawResolved) : rawResolved;
          resolvedUrl = normalizeAssetUrl(modified);
          const retryTarget =
            imgLoader instanceof THREE.TextureLoader && !/^(blob:|data:)/i.test(resolvedUrl)
              ? appendBustParam(resolvedUrl)
              : resolvedUrl;
          try {
            const tex = await fallbackLoader.loadAsync(retryTarget);
            tex.userData.mimeType = sourceDef.mimeType;
            return tex;
          } catch (err) {
            retryErr = err;
          }
        }

        report.failed++;
        if (report.failedSamples.length < 6) {
          const reason =
            report.failedSamples.length < 4
              ? await probeAssetFailureReason(resolvedUrl, retryErr)
              : retryErr instanceof Error
                ? retryErr.message
                : String(retryErr ?? 'Load failed');
          report.failedSamples.push({
            uri: logicalUri,
            url: resolvedUrl || logicalUri,
            reason,
          });
        }
        throw retryErr;
      });
    };

    return { name: 'ResilientTexturePlugin' };
  });
}

const loadingManager = new THREE.LoadingManager();
loadingManager.addHandler(/\.tga$/i, new TGALoader(loadingManager));

const sharedSceneResources = new SharedSceneResources(MOBILE_ASSETS);
const gltfLoader = new GLTFLoader(loadingManager);
gltfLoader.register(parser => {
  sharedSceneResources.bind(parser);
  return { name: 'SharedSceneResources' };
});
attachResilientTexturePlugin(gltfLoader);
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
  if (!rawUrl) return rawUrl;
  if (activeAssetUrlResolver) return activeAssetUrlResolver(rawUrl);
  if (isLocalModAssetPath(rawUrl)) return resolveModAssetUrlAsync(rawUrl);
  return rawUrl;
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

function normalizeCacheTargetPath(raw: string): string {
  return raw
    .trim()
    .split(/[?#]/)[0]
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

function encodePathBySegments(normPath: string): string {
  return normPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function keyMatchesAssetUrl(
  key: string,
  rawUrl: string,
  normPath: string,
  encodedSegs: string,
  encodedFull: string
): boolean {
  if (!key) return false;
  if (key === rawUrl || key === normPath || key.startsWith(`${rawUrl}::`) || key.startsWith(`${normPath}::`)) {
    return true;
  }
  const keyBase = key.split('::')[0].split(/[?#]/)[0];
  const keyNorm = keyBase.replace(/\\/g, '/').replace(/^\.\//, '');
  if (
    keyNorm === normPath ||
    keyNorm.endsWith(`/${normPath}`) ||
    keyNorm.includes(encodedSegs) ||
    key.includes(rawUrl) ||
    key.includes(encodedSegs) ||
    key.includes(encodedFull)
  ) {
    return true;
  }
  try {
    const decoded = decodeURIComponent(keyNorm);
    if (decoded === normPath || decoded.endsWith(`/${normPath}`) || decoded.includes(normPath)) {
      return true;
    }
  } catch {
    // ignore malformed URI sequences
  }
  return false;
}

export function invalidateModelAssetCache(url?: string): void {
  if (!url || url.includes('/shared/')) sharedSceneResources.clear();
  if (!url) {
    modelCache.clear();
    sceneBufferCache.clear();
    prefabSourceSceneCache.clear();
    liveSceneSourceCache.clear();
    metaCache.clear();
    for (const tex of texCache.values()) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
    }
    texCache.clear();
    reusableTextureLru.clear();
    for (const tex of skyboxCache.values()) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
    }
    skyboxCache.clear();
    return;
  }
  const norm = normalizeCacheTargetPath(url);
  const encodedSegs = encodePathBySegments(norm);
  const encodedFull = encodeURIComponent(norm);

  for (const key of Array.from(modelCache.keys())) {
    if (keyMatchesAssetUrl(key, url, norm, encodedSegs, encodedFull)) {
      modelCache.delete(key);
    }
  }
  for (const key of Array.from(sceneBufferCache.keys())) {
    if (
      key.startsWith('blob:') ||
      keyMatchesAssetUrl(key, url, norm, encodedSegs, encodedFull)
    ) {
      sceneBufferCache.delete(key);
    }
  }
  for (const key of Array.from(prefabSourceSceneCache.keys())) {
    if (
      key.startsWith('blob:') ||
      keyMatchesAssetUrl(key, url, norm, encodedSegs, encodedFull)
    ) {
      prefabSourceSceneCache.delete(key);
    }
  }
  for (const key of Array.from(liveSceneSourceCache.keys())) {
    if (keyMatchesAssetUrl(key, url, norm, encodedSegs, encodedFull)) {
      liveSceneSourceCache.delete(key);
    }
  }
  for (const key of Array.from(metaCache.keys())) {
    if (keyMatchesAssetUrl(key, url, norm, encodedSegs, encodedFull)) {
      metaCache.delete(key);
    }
  }
  for (const [key, tex] of Array.from(texCache.entries())) {
    if (key.startsWith('blob:') || keyMatchesAssetUrl(key, url, norm, encodedSegs, encodedFull)) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
      texCache.delete(key);
    }
  }
  for (const [key, tex] of Array.from(skyboxCache.entries())) {
    if (key.startsWith('blob:') || keyMatchesAssetUrl(key, url, norm, encodedSegs, encodedFull)) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
      skyboxCache.delete(key);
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
// A live terrain's draw range can contain only the camera-visible triangles.
// A prefab from that scene needs the original full topology in its own view.
const prefabIndices = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();

export function registerPrefabIndices(draw: THREE.BufferGeometry, indices: THREE.BufferAttribute): void {
  prefabIndices.set(draw, indices);
}

const liveSceneSourceCache = new Map<
  string,
  { root: THREE.Object3D } & IndexedGlbNodes
>();

/**
 * Registers an already-loaded live scene GLB root so `#node=` prefab thumbnails
 * and placements reuse it without downloading & parsing the entire scene GLB a second time.
 */
export function registerLivePrefabSourceScene(
  baseUrl: string,
  source: { root: THREE.Object3D } & IndexedGlbNodes
): () => void {
  if (!baseUrl) return () => {};
  liveSceneSourceCache.set(baseUrl, source);
  return () => {
    if (liveSceneSourceCache.get(baseUrl) === source) {
      liveSceneSourceCache.delete(baseUrl);
    }
  };
}
interface ModelSource {
  root: THREE.Object3D;
  animations: THREE.AnimationClip[];
  missingTextures?: boolean;
}
const modelCache = new Map<string, Promise<ModelSource>>();
const skyboxCache = new Map<string, THREE.CubeTexture>();
const texCache = new Map<string, THREE.Texture>();
// Bounded LRU keeping shared reusable scene textures (`terrain-tiles/`, `shared/tex/`, lightbeam)
// alive across scene switches so returning to visited scenes never re-decodes/re-uploads them.
const reusableTextureLru = new Map<string, THREE.Texture>();
const REUSABLE_TEXTURE_KEY_RE = /terrain-tiles\/|shared\/tex\/|Lightbeam_Cloud_Alpha/i;
// Scene GLBs are parsed per load. Track their textures before shader conversion
// drops maps or moves them to uniforms. Cached actors and weapons own their maps separately.
// Prefabs cloned from a live root can still need its exact material and texture.
const borrowedSceneRoots = new WeakSet<THREE.Object3D>();
const sceneTextures = new WeakMap<THREE.Object3D, Set<THREE.Texture>>();
const textureOwners = new WeakMap<THREE.Texture, number>();
const textureKeys = new WeakMap<THREE.Texture, string>();

function retainInReusableLru(key: string, tex: THREE.Texture): void {
  const maxEntries = MOBILE_ASSETS ? 48 : 120;
  reusableTextureLru.delete(key);
  reusableTextureLru.set(key, tex);
  while (reusableTextureLru.size > maxEntries) {
    const oldest = reusableTextureLru.entries().next().value as [string, THREE.Texture] | undefined;
    if (!oldest) break;
    const [oldKey, oldTex] = oldest;
    reusableTextureLru.delete(oldKey);
    if ((textureOwners.get(oldTex) ?? 0) === 0) {
      if (texCache.get(oldKey) === oldTex) texCache.delete(oldKey);
      oldTex.dispose();
    }
  }
}

export function retainSceneTextures(owner: THREE.Object3D, textures: Iterable<THREE.Texture>): void {
  const retained = sceneTextures.get(owner) ?? new Set<THREE.Texture>();
  for (const tex of textures) {
    if (retained.has(tex)) continue;
    retained.add(tex);
    textureOwners.set(tex, (textureOwners.get(tex) ?? 0) + 1);
  }
  sceneTextures.set(owner, retained);
}

// Estimate the retained map's mipmapped colour and control textures, geometry
// and node graph. Count shared resources once and reject unresolved images.
function measureScene(root: THREE.Object3D, uploaded?: (texture: THREE.Texture) => boolean) {
  let borrowed = false;
  const textures = new Set<THREE.Texture>();
  const buffers = new Set<ArrayBufferLike>();
  let bytes = 0;
  root.traverse(node => {
    bytes += 2048;
    if (borrowedSceneRoots.has(node)) borrowed = true;
    for (const texture of sceneTextures.get(node) ?? []) textures.add(texture);
    const mesh = node as THREE.Mesh;
    if (!mesh.geometry) return;
    const g = mesh.geometry;
    for (const attribute of Object.values(g.attributes)) buffers.add(attribute.array.buffer);
    if (g.index) buffers.add(g.index.array.buffer);
  });
  for (const buf of buffers) bytes += buf.byteLength * 2;
  const sizes: { texture: THREE.Texture; size: number; resident: boolean }[] = [];
  for (const texture of textures) {
    const image = texture.image as { width?: number; height?: number } | undefined;
    // Three allocates a GPU copy on first draw. Off-camera buildings and
    // hidden NPCs often only have CPU pixels when a player leaves the map.
    const resident = uploaded?.(texture) ?? true;
    const pixelBytes = 4 + (resident ? (texture.generateMipmaps ? 16 / 3 : 4) : 0);
    const size = image?.width && image.height
      ? image.width * image.height * pixelBytes : Infinity;
    sizes.push({ texture, size, resident });
    bytes += size;
  }
  return { bytes, sizes, borrowed };
}

export function estimateSceneBytes(root: THREE.Object3D): number {
  return measureScene(root).bytes;
}

/** A small device can retain the assembled geometry without retaining all
 * decoded images. Only detach private, reloadable standard-pack textures.
 * The scene remains detached until every requested source is ready again. */
export function parkSceneResources(root: THREE.Object3D, uploaded?: (texture: THREE.Texture) => boolean) {
  const { bytes, sizes, borrowed } = measureScene(root, uploaded);
  const pending: Array<() => Promise<void>> = [];
  // Pop the largest never-drawn textures first. A second trim can make room
  // for a more recent map without re-parsing this map's scene graph.
  sizes.sort((a, b) => Number(b.resident) - Number(a.resident) || a.size - b.size);
  return {
    bytes,
    get needsRestore() { return pending.length > 0; },
    fit(budget: number): boolean {
      if (!Number.isFinite(this.bytes)) return false;
      if (this.bytes <= budget) return true;
      if (borrowed) return false;
      const release: THREE.Texture[] = [];
      let next = sizes.length;
      let remaining = this.bytes;
      while (remaining > budget) {
        if (next === 0) return false;
        const { texture, size } = sizes[--next];
        if (textureOwners.get(texture) !== 1) continue;
        if (!sharedSceneResources.requestFor(texture)) continue;
        release.push(texture);
        remaining -= size;
      }
      // Do not partly dismantle a map if the caller must discard it anyway.
      sizes.length = next;
      this.bytes = remaining;
      for (const texture of release) {
        const request = sharedSceneResources.requestFor(texture)!;
        pending.push(() => sharedSceneResources.restore(texture, request));
        texture.dispose();
        texture.source = new THREE.Source(null);
      }
      return true;
    },
    restore(): Promise<void> | undefined {
      if (pending.length) return Promise.all(pending.map(load => load())).then(() => {});
    },
  };
}

export function releaseSceneTextures(owner: THREE.Object3D): void {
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
    if (key && REUSABLE_TEXTURE_KEY_RE.test(key) && texCache.get(key) === tex) {
      retainInReusableLru(key, tex);
      continue;
    }
    if (key && texCache.get(key) === tex) texCache.delete(key);
    tex.dispose();
  }
}

export function applyOriginalGlbNodeNames(
  sceneRoot: THREE.Object3D,
  associations?: Map<THREE.Object3D, { nodes?: number } | undefined>,
  jsonNodes?: Array<{ name?: string }>
): void {
  if (!associations || !jsonNodes?.length) return;
  const exactJsonNames = new Set<string>();
  for (const n of jsonNodes) {
    if (n?.name) exactJsonNames.add(n.name);
  }
  const nodeAssocCounts = new Map<number, number>();
  sceneRoot.traverse((obj) => {
    const idx = associations.get(obj)?.nodes;
    if (idx !== undefined) nodeAssocCounts.set(idx, (nodeAssocCounts.get(idx) ?? 0) + 1);
  });
  sceneRoot.traverse((obj) => {
    const idx = associations.get(obj)?.nodes;
    if (idx === undefined) return;
    const origName = jsonNodes[idx]?.name;
    if (!origName || origName === obj.name) return;
    const sanitized = THREE.PropertyBinding.sanitizeNodeName(origName);
    const isExactSanitized = obj.name === sanitized;
    const isDedupSuffix =
      obj.name.startsWith(`${sanitized}_`) &&
      /^\d+$/.test(obj.name.slice(sanitized.length + 1));
    const isAliased = (nodeAssocCounts.get(idx) ?? 0) > 1;
    if (isExactSanitized || (isDedupSuffix && (!isAliased || !exactJsonNames.has(obj.name)))) {
      obj.userData._jyx3OrigName = origName;
    }
  });
}

function retainMaterialTextures(root: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((obj) => {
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
  retainSceneTextures(root, textures);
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
  applyOriginalGlbNodeNames(gltf.scene, parser?.associations, parser?.json?.nodes);
  retainMaterialTextures(gltf.scene);
  const report = gltf.parser ? parserTextureReports.get(gltf.parser as object) : undefined;
  if (report) {
    gltf.userData = { ...(gltf.userData ?? {}), _jyx3TextureReport: report };
  }
  return gltf;
}

const pendingTextures = new Set<Promise<void>>();
const textureLoads = new WeakMap<THREE.Texture, Promise<void>>();

function trackTexturePromise(p: Promise<void>, pending = pendingTextures): void {
  if (pending.has(p)) return;
  pending.add(p);
  void p.finally(() => {
    pending.delete(p);
  });
}

/**
 * Registers any async scene asset promise (textures, 3D foliage templates, weather overlays,
 * boat models, chest clips) so the loading curtain waits until it finishes before revealing the scene.
 */
export function trackPendingAsset(p: Promise<unknown>): void {
  const settled = p.then(
    () => undefined,
    () => undefined
  );
  trackTexturePromise(settled);
}

export async function waitForPendingTextures(timeoutMs = 2200, pending = pendingTextures): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (let pass = 0; pass < 3; pass++) {
    if (pending.size === 0) break;
    const rem = deadline - Date.now();
    if (rem <= 0) break;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled(Array.from(pending)),
      new Promise<void>((r) => { timer = setTimeout(r, rem); }),
    ]);
    clearTimeout(timer);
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

// Only the exporter's paths are safe to resolve ahead of the MOD's own
// URL resolver. Reject dot segments, query overrides and mixed local metadata.
export function isStockScene(gltfUrl?: string, metaUrl?: string): boolean {
  return /^\/assets\/jyx2-3d\/scenes\/(?:[\w-]+\/)*[\w-]+\.glb$/.test(gltfUrl ?? '') &&
    (!metaUrl || /^\/assets\/jyx2-3d\/scenes\/(?:[\w-]+\/)*[\w-]+\.meta\.json$/.test(metaUrl));
}

// Start the selected stock map's requests before synchronous WebGL setup.
export function primeSceneRequests(gltfUrl?: string, metaUrl?: string): boolean {
  if (!gltfUrl || !isStockScene(gltfUrl, metaUrl)) return false;
  void fetchGlbBuffer(withBasePath(gltfUrl)).catch(() => {});
  if (metaUrl) void fetchResolvedSceneMeta(withBasePath(metaUrl)).catch(() => {});
  return true;
}

export function primeSceneBytes(gltfUrl: string, cancelled: () => boolean): void {
  const url = withBasePath(gltfUrl);
  void fetchGlbBuffer(url).then(buffer => {
    if (cancelled()) return;
    const path = THREE.LoaderUtils.extractUrlBase(url);
    return sharedSceneResources.prime(path, readGlbExternalUris(buffer), cancelled);
  }).catch(() => {});
}

export async function fetchSceneMeta(metaUrl: string): Promise<Jyx2SceneMeta> {
  const resolved = await resolveAssetUrl(metaUrl);
  return fetchResolvedSceneMeta(withBasePath(resolved));
}

function fetchResolvedSceneMeta(url: string): Promise<Jyx2SceneMeta> {
  let cached = metaCache.get(url);
  if (!cached) {
    cached = fetchWithRetry(url, undefined, { retries: 3, timeoutMs: 20_000 })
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
    chestClipsPromise = fetchWithRetry(withBasePath('/assets/jyx2-3d/chest-clips.json'), undefined, {
      retries: 2,
      timeoutMs: 15_000,
    })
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
    const maxBuffers = MOBILE_ASSETS ? 2 : 8;
    if (sceneBufferCache.size >= maxBuffers) {
      const oldestKey = sceneBufferCache.keys().next().value;
      if (oldestKey) sceneBufferCache.delete(oldestKey);
    }
    const isLocalDynamic =
      gltfUrl.startsWith('blob:') ||
      gltfUrl.includes('jyx3mod') ||
      gltfUrl.includes('/__jyx3_fs__/') ||
      /[?&]rev=/.test(gltfUrl);
    cached = withModelFetchSlot(() =>
      fetchWithRetry(
        gltfUrl,
        isLocalDynamic ? { cache: 'no-store' } : undefined,
        { retries: 3, timeoutMs: 45_000 }
      ).then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch scene GLB ${gltfUrl}: ${r.status}`);
        return r.arrayBuffer();
      })
    ).catch((err) => {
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
  attachResilientTexturePlugin(loader);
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
  const live = liveSceneSourceCache.get(baseUrl);
  if (live) {
    borrowedSceneRoots.add(live.root);
    live.root.updateMatrixWorld(true);
    return live;
  }
  let cached = prefabSourceSceneCache.get(baseUrl);
  if (!cached) {
    const maxPrefabScenes = MOBILE_ASSETS ? 2 : 6;
    if (prefabSourceSceneCache.size >= maxPrefabScenes) {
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
  const toStrip: THREE.Object3D[] = [];
  clone.traverse((child) => {
    if (
      child.userData?._jyx3StaticBatch ||
      child.userData?.isJyx2Outline ||
      child.userData?.isJyx2GhostDepth
    ) {
      toStrip.push(child);
    }
  });
  for (const s of toStrip) {
    s.parent?.remove(s);
  }
  clone.position.set(0, 0, 0);
  clone.quaternion.copy(wQuat);
  clone.scale.copy(wScale);
  clone.visible = true;
  clone.traverse((child) => {
    child.visible = true;
    const mesh = child as THREE.Mesh;
    const indices = mesh.isMesh && prefabIndices.get(mesh.geometry);
    if (indices) {
      mesh.geometry = mesh.geometry.clone().setIndex(indices.clone());
      mesh.geometry.setDrawRange(0, indices.count);
    }
    if (child.userData) {
      // Live scene sources may have just their parent draw suppressed by batching.
      if (typeof child.userData._jyx3BatchedParentMask === 'number') {
        child.layers.mask = child.userData._jyx3BatchedParentMask;
        delete child.userData._jyx3BatchedParentMask;
      }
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
      cached = withModelFetchSlot(() =>
        fetchWithRetry(resolved, undefined, { retries: 3, timeoutMs: 45_000 })
          .then((r) => {
            if (!r.ok) throw new Error(`Failed to fetch FBX ${resolved}: ${r.status}`);
            return r.arrayBuffer();
          })
          .then((buf) => {
            const group = fbxLoader.parse(buf, THREE.LoaderUtils.extractUrlBase(resolved));
            return {
              root: group,
              animations: group.animations ?? [],
            };
          })
      ).catch((err) => {
        modelCache.delete(cacheKey);
        throw err;
      });
    } else if (fmt === 'obj') {
      cached = withModelFetchSlot(() =>
        fetchWithRetry(resolved, undefined, { retries: 3, timeoutMs: 45_000 })
          .then((r) => {
            if (!r.ok) throw new Error(`Failed to fetch OBJ ${resolved}: ${r.status}`);
            return r.text();
          })
          .then((text) => ({
            root: objLoader.parse(text),
            animations: [] as THREE.AnimationClip[],
          }))
      ).catch((err) => {
        modelCache.delete(cacheKey);
        throw err;
      });
    } else {
      const gltfPromise =
        fmt === 'glb'
          ? fetchGlbBuffer(resolved).then((buf) => {
              const basePath = THREE.LoaderUtils.extractUrlBase(resolved);
              return needsModRelativeUriMapping(url, resolved)
                ? parseGlbWithModRelativeUris(buf, url, basePath)
                : gltfLoader.parseAsync(buf, basePath);
            })
          : gltfLoader.loadAsync(resolved);
      cached = gltfPromise
        .then((gltf) => ({
          root: gltf.scene,
          animations: gltf.animations ?? [],
          missingTextures: !!getGltfTextureReport(gltf)?.failed,
        }))
        .catch((err) => {
          if (modelCache.get(cacheKey) === cached) modelCache.delete(cacheKey);
          throw err;
        });
    }
    modelCache.set(cacheKey, cached);
  }
  const loaded = await cached;
  // GLTFLoader can resolve a model even after every retry for an image failed.
  // Let the current frame use the fallback, but let the next load try again.
  if (loaded.missingTextures) {
    if (modelCache.get(cacheKey) === cached) modelCache.delete(cacheKey);
    const root = SkeletonUtils.clone(loaded.root);
    // Concurrent callers share the parse, so give each a disposable fallback.
    // Keep successful maps alive until the last fallback instance leaves.
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) mesh.geometry = mesh.geometry.clone();
      if (mesh.material) mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(material => material.clone()) : mesh.material.clone();
    });
    retainMaterialTextures(root);
    return { root, animations: loaded.animations };
  }
  markSharedModelSubtree(loaded.root);
  return {
    root: SkeletonUtils.clone(loaded.root),
    animations: loaded.animations,
  };
}

export function loadSkyboxCubemap(baseUrl: string): THREE.CubeTexture {
  const isLocal = isLocalModAssetPath(baseUrl);
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const resolvedBase = withBasePath(isLocal ? resolveModAssetUrlSync(cleanBase) : cleanBase);
  const existing = skyboxCache.get(resolvedBase);
  if (existing) return existing;
  const faces = ['px.jpg', 'nx.jpg', 'py.jpg', 'ny.jpg', 'pz.jpg', 'nz.jpg'];
  if (isLocal && isLocalModAssetPath(resolvedBase)) {
    // Browser IDB / fs-handle mode cannot resolve a directory URL synchronously; resolve each face asynchronously.
    const tex = new THREE.CubeTexture();
    tex.colorSpace = THREE.SRGBColorSpace;
    let settle: (() => void) | undefined;
    trackTexturePromise(new Promise<void>((resolve) => { settle = resolve; }));
    skyboxCache.set(resolvedBase, tex);
    void (async () => {
      try {
        const urls = await Promise.all(
          faces.map(async (f) => withBasePath(await resolveModAssetUrlAsync(`${cleanBase}/${f}`)))
        );
        const imgs = await Promise.all(
          urls.map(
            (u) =>
              new Promise<HTMLImageElement | null>((resolve) => {
                if (typeof Image === 'undefined') { resolve(null); return; }
                const im = new Image();
                im.crossOrigin = 'anonymous';
                im.onload = () => resolve(im);
                im.onerror = () => resolve(null);
                im.src = u;
              })
          )
        );
        if (imgs.every((im): im is HTMLImageElement => Boolean(im))) {
          tex.images = imgs;
          tex.needsUpdate = true;
        }
      } finally {
        settle?.();
      }
    })();
    return tex;
  }
  let settle: (() => void) | undefined;
  const p = new Promise<void>((resolve) => {
    settle = resolve;
  });
  trackTexturePromise(p);
  const done = () => settle?.();
  // Resolve each face individually so query params (e.g. `?rev=1` on local MOD URLs) stay at the end of the URL.
  const faceUrls = faces.map((f) =>
    withBasePath(isLocal ? resolveModAssetUrlSync(`${cleanBase}/${f}`) : `${cleanBase}/${f}`)
  );
  const tex = cubeLoader.load(faceUrls, done, undefined, done);
  tex.colorSpace = THREE.SRGBColorSpace;
  skyboxCache.set(resolvedBase, tex);
  return tex;
}

export function loadCachedTexture(
  url: string,
  opts: {
    isControlMap?: boolean;
    repeat?: boolean;
    pending?: Set<Promise<void>>;
    onError?: (info: { url: string; resolvedUrl: string; reason: string }) => void;
  } = {}
): THREE.Texture {
  const isLocal = isLocalModAssetPath(url);
  const resolvedUrl = withBasePath(isLocal ? resolveModAssetUrlSync(url) : url);
  const needsAsyncResolve = isLocal && isLocalModAssetPath(resolvedUrl);
  const key = `${opts.isControlMap ? 'ctrl' : 'srgb'}:${opts.repeat ? 'r' : 'c'}:${needsAsyncResolve ? `local:${url}` : resolvedUrl}`;
  const cached = texCache.get(key);
  if (cached) {
    const loading = textureLoads.get(cached);
    if (loading) trackTexturePromise(loading, opts.pending);
    if (reusableTextureLru.has(key)) {
      reusableTextureLru.delete(key);
      reusableTextureLru.set(key, cached);
    }
    return cached;
  }

  const configureTex = (t: THREE.Texture) => {
    t.flipY = false;
    if (opts.isControlMap) {
      t.colorSpace = THREE.NoColorSpace;
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      t.magFilter = THREE.LinearFilter;
      // Terrain blends also read a coarser footprint of these linear weights.
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
    } else {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.anisotropy = MOBILE_ASSETS ? 4 : 16;
    }
  };

  let settle: (() => void) | undefined;
  const p = new Promise<void>((resolve) => {
    settle = resolve;
  });
  trackTexturePromise(p, opts.pending);
  const done = () => settle?.();

  if (needsAsyncResolve) {
    // Tauri staged install (before cache warm), Browser IDB, or fs-handle mode cannot resolve
    // a MOD-relative `assets/...` path synchronously; return a configured Texture and populate it async.
    const tex = new THREE.Texture();
    configureTex(tex);
    textureLoads.set(tex, p);
    void p.then(() => textureLoads.delete(tex));
    texCache.set(key, tex);
    textureKeys.set(tex, key);
    void (async () => {
      try {
        const asyncUrl = withBasePath(await resolveModAssetUrlAsync(url));
        if (!asyncUrl || isLocalModAssetPath(asyncUrl)) {
          if (texCache.get(key) === tex) texCache.delete(key);
          opts.onError?.({
            url,
            resolvedUrl: asyncUrl || url,
            reason: 'Unresolved local MOD asset path',
          });
          done();
          return;
        }
        textureLoader.load(
          asyncUrl,
          (loaded) => {
            tex.image = loaded.image;
            tex.needsUpdate = true;
            done();
          },
          undefined,
          () => {
            if (texCache.get(key) === tex) texCache.delete(key);
            void probeAssetFailureReason(asyncUrl, 'Texture load failed').then((reason) => {
              opts.onError?.({ url, resolvedUrl: asyncUrl, reason });
            });
            done();
          }
        );
      } catch (err) {
        if (texCache.get(key) === tex) texCache.delete(key);
        opts.onError?.({
          url,
          resolvedUrl,
          reason: err instanceof Error ? err.message : String(err ?? 'Texture resolve failed'),
        });
        done();
      }
    })();
    return tex;
  }

  let retried = false;
  const onError = () => {
    // Transient network drops on mobile must not permanently poison texCache with a blank texture.
    if (!retried && !/^(blob:|data:|jyx3mod:|pack:|asset:|tauri:|file:)/i.test(resolvedUrl)) {
      retried = true;
      const retryUrl = `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}_jyx3_r=1`;
      textureLoader.load(
        retryUrl,
        (retryTex) => {
          tex.image = retryTex.image;
          tex.needsUpdate = true;
          done();
        },
        undefined,
        () => {
          if (texCache.get(key) === tex) texCache.delete(key);
          void probeAssetFailureReason(resolvedUrl, 'Texture load failed').then((reason) => {
            opts.onError?.({ url, resolvedUrl, reason });
          });
          done();
        }
      );
      return;
    }
    if (texCache.get(key) === tex) texCache.delete(key);
    void probeAssetFailureReason(resolvedUrl, 'Texture load failed').then((reason) => {
      opts.onError?.({ url, resolvedUrl, reason });
    });
    done();
  };
  const tex = textureLoader.load(resolvedUrl, done, undefined, onError);
  textureLoads.set(tex, p);
  void p.then(() => textureLoads.delete(tex));
  if (tex.image) {
    done();
  }
  configureTex(tex);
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
    if (mesh.customDepthMaterial && !mesh.customDepthMaterial.userData?._sharedCachedMaterial) {
      resources.add(mesh.customDepthMaterial);
    }
    if (mesh.customDistanceMaterial && !mesh.customDistanceMaterial.userData?._sharedCachedMaterial) {
      resources.add(mesh.customDistanceMaterial);
    }
    if (!mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && !mat.userData?._sharedCachedMaterial) resources.add(mat);
    }
  });
  for (const resource of resources) resource.dispose();
}

registerAssetCacheInvalidator(invalidateModelAssetCache);
registerModAssetUrlResolverTarget(setModAssetUrlResolver);
