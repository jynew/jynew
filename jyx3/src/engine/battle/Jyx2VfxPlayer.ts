import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type {
  Jyx2VfxCatalog,
  Jyx2VfxColorGradient,
  Jyx2VfxFlipbookData,
  Jyx2VfxMaterialData,
  Jyx2VfxMeshObjectData,
  Jyx2VfxParticleEmitterData,
  Jyx2VfxPrefabDef,
} from '../../core/vfx/jyx2VfxTypes';
import type { SkillVfxConfig } from '../../core/schema/modSchema';
import { withBasePath } from '../../platform/basePath';
import {
  getRuntimeAssetContextVersion,
  isLocalModAssetPath,
  registerAssetCacheInvalidator,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../../assets/assetResolver';
import {
  getModCustomVfxPrefabById,
  getModCustomVfxPrefabs,
} from '../../assets/customVfx';
import { disposeObjectSubtree, loadNativeModelAsset, markSharedModelSubtree } from '../core/AssetCache';
import {
  createGhostDepthMaterial,
  createGhostShadowMaterial,
} from '../pipeline/NativeMaterialSystem';

const VFX_CATALOG_URL = '/assets/jyx2-3d/vfx/vfx-catalog.json';

let catalogPromise: Promise<Jyx2VfxCatalog | null> | null = null;
let cachedCatalog: Jyx2VfxCatalog | null = null;
const cachedPrefabsById = new Map<string, Jyx2VfxPrefabDef>();

export async function loadJyx2VfxCatalog(): Promise<Jyx2VfxCatalog | null> {
  if (cachedCatalog) return cachedCatalog;
  if (!catalogPromise) {
    const attempt = async (): Promise<Jyx2VfxCatalog | null> => {
      for (let retry = 0; retry < 2; retry++) {
        try {
          const res = await fetch(withBasePath(VFX_CATALOG_URL));
          if (res.ok) {
            const data = (await res.json()) as Jyx2VfxCatalog;
            cachedCatalog = data;
            cachedPrefabsById.clear();
            for (const p of data.prefabs) {
              cachedPrefabsById.set(p.id, p);
            }
            return data;
          }
        } catch {
          // Retry once on transient mobile/CDN hiccup
        }
        if (retry === 0) await new Promise((r) => setTimeout(r, 350));
      }
      catalogPromise = null;
      return null;
    };
    catalogPromise = attempt();
  }
  return catalogPromise;
}

export function preloadJyx2VfxCatalog(): void {
  void loadJyx2VfxCatalog();
}

export function getCachedJyx2VfxCatalog(): Jyx2VfxCatalog | null {
  return cachedCatalog;
}

/** A MOD may ship its own prefabs here; ids win over the built-in catalog while the MOD is active. */
export const MOD_VFX_CATALOG_PATH = 'assets/vfx/vfx-catalog.json';
const modPrefabsById = new Map<string, Jyx2VfxPrefabDef>();
let modCatalogPromise: Promise<void> | null = null;
let modCatalogVersion = -1;

/** Loads the active MOD's `assets/vfx/vfx-catalog.json` (once per asset context; missing is fine). */
export function loadModVfxCatalog(): Promise<void> {
  const version = getRuntimeAssetContextVersion();
  if (modCatalogPromise && modCatalogVersion === version) return modCatalogPromise;
  modCatalogVersion = version;
  modPrefabsById.clear();
  modCatalogPromise = resolveModAssetUrlAsync(MOD_VFX_CATALOG_PATH)
    .then(async (url) => {
      if (!url || url === MOD_VFX_CATALOG_PATH) return; // no MOD asset context
      const res = await fetch(withBasePath(url));
      if (!res.ok) return;
      const data = (await res.json()) as Partial<Jyx2VfxCatalog>;
      if (modCatalogVersion !== version || !Array.isArray(data.prefabs)) return;
      for (const p of data.prefabs) if (p && typeof p.id === 'string') modPrefabsById.set(p.id, p);
    })
    .catch(() => undefined);
  return modCatalogPromise;
}

export function getCachedJyx2VfxPrefab(id: string): Jyx2VfxPrefabDef | undefined {
  const custom = getModCustomVfxPrefabById(id);
  if (custom) return custom;
  if (modCatalogVersion === getRuntimeAssetContextVersion()) {
    const own = modPrefabsById.get(id);
    if (own) return own;
  }
  return cachedPrefabsById.get(id);
}

/** Merges MOD custom VFX prefabs, `assets/vfx/vfx-catalog.json`, and built-in 98 prefabs (deduped by id, custom first). */
export function getAllAvailableVfxPrefabs(
  extraCustom?: Jyx2VfxPrefabDef[]
): Jyx2VfxPrefabDef[] {
  const out: Jyx2VfxPrefabDef[] = [];
  const seen = new Set<string>();
  const push = (list: Iterable<Jyx2VfxPrefabDef>) => {
    for (const p of list) {
      if (!p || !p.id || seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
  };
  if (extraCustom?.length) push(extraCustom);
  push(getModCustomVfxPrefabs());
  if (modCatalogVersion === getRuntimeAssetContextVersion()) {
    push(modPrefabsById.values());
  }
  if (cachedCatalog?.prefabs) push(cachedCatalog.prefabs);
  return out;
}

/** Built-in VFX paths are site-absolute; a MOD's own `assets/...` paths go through its resolver. */
let resolvedLocalVfxVersion = -1;
const resolvedLocalVfxUrls = new Map<string, string>();

function syncVfxLocalUrlCache(): void {
  const cur = getRuntimeAssetContextVersion();
  if (resolvedLocalVfxVersion !== cur) {
    resolvedLocalVfxVersion = cur;
    resolvedLocalVfxUrls.clear();
  }
}

function resolveVfxAssetUrl(url: string): string {
  if (!isLocalModAssetPath(url)) return withBasePath(url);
  syncVfxLocalUrlCache();
  const cached = resolvedLocalVfxUrls.get(url);
  if (cached) return cached;
  const sync = resolveModAssetUrlSync(url);
  if (sync && !isLocalModAssetPath(sync)) {
    resolvedLocalVfxUrls.set(url, withBasePath(sync));
    return withBasePath(sync);
  }
  return withBasePath(sync || url);
}

async function resolveVfxAssetUrlAsync(url: string): Promise<string> {
  if (!isLocalModAssetPath(url)) return withBasePath(url);
  syncVfxLocalUrlCache();
  const cached = resolvedLocalVfxUrls.get(url);
  if (cached) return cached;
  const resolved = await resolveModAssetUrlAsync(url);
  const finalUrl = withBasePath(resolved || url);
  if (resolved && !isLocalModAssetPath(resolved)) {
    resolvedLocalVfxUrls.set(url, finalUrl);
  }
  return finalUrl;
}

// ============================================================================
// Texture & Mesh Geometry Caches (Unity UV / Meter conventions)
// ============================================================================

const vfxTexLoader = new THREE.TextureLoader();
const vfxTexCache = new Map<string, THREE.Texture>();
const vfxTexReadyCache = new Map<string, Promise<void>>();

registerAssetCacheInvalidator((url) => {
  if (!url) {
    for (const tex of vfxTexCache.values()) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
    }
    vfxTexCache.clear();
    vfxTexReadyCache.clear();
    resolvedLocalVfxUrls.clear();
    vfxGeoCache.clear();
    vfxDragonSceneCache.clear();
    return;
  }
  const norm = url.replace(/\\/g, '/').replace(/^\.\//, '');
  for (const [k, tex] of Array.from(vfxTexCache.entries())) {
    if (k.includes(norm)) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
      vfxTexCache.delete(k);
      vfxTexReadyCache.delete(k);
    }
  }
  for (const k of Array.from(resolvedLocalVfxUrls.keys())) {
    if (k.includes(norm)) resolvedLocalVfxUrls.delete(k);
  }
  for (const k of Array.from(vfxGeoCache.keys())) {
    if (k.includes(norm)) vfxGeoCache.delete(k);
  }
  for (const k of Array.from(vfxDragonSceneCache.keys())) {
    if (k.includes(norm)) vfxDragonSceneCache.delete(k);
  }
});
let whitePixelTex: THREE.DataTexture | null = null;

function getWhiteTex(): THREE.DataTexture {
  if (!whitePixelTex) {
    whitePixelTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    whitePixelTex.needsUpdate = true;
  }
  return whitePixelTex;
}

interface VfxTexMeta {
  ready: boolean;
  failed: boolean;
  lumaAsAlpha: boolean;
  monoAlphaMask: boolean;
  listeners: Array<(meta: VfxTexMeta) => void>;
}

const vfxTexMetaCache = new WeakMap<THREE.Texture, VfxTexMeta>();
let vfxInspectCanvas: HTMLCanvasElement | null = null;

function inspectVfxTextureAlpha(tex: THREE.Texture): { lumaAsAlpha: boolean; monoAlphaMask: boolean } {
  if (typeof document === 'undefined') return { lumaAsAlpha: false, monoAlphaMask: false };
  const img = tex.image as (HTMLImageElement | HTMLCanvasElement | ImageBitmap) | undefined;
  if (!img) return { lumaAsAlpha: false, monoAlphaMask: false };
  const iw = (img as { width?: number }).width ?? 0;
  const ih = (img as { height?: number }).height ?? 0;
  if (iw <= 0 || ih <= 0) return { lumaAsAlpha: false, monoAlphaMask: false };
  try {
    if (!vfxInspectCanvas) {
      vfxInspectCanvas = document.createElement('canvas');
      vfxInspectCanvas.width = 32;
      vfxInspectCanvas.height = 32;
    }
    const ctx = vfxInspectCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { lumaAsAlpha: false, monoAlphaMask: false };
    ctx.clearRect(0, 0, 32, 32);
    ctx.drawImage(img as CanvasImageSource, 0, 0, 32, 32);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    let minAlpha = 255;
    let minLum = 255;
    let maxLum = 0;
    let maxSpread = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < minAlpha) minAlpha = a;
      const lum = Math.max(r, g, b);
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
      if (lum > 16) {
        const spread = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
        if (spread > maxSpread) maxSpread = spread;
      }
    }
    // RGB-only textures (no alpha channel) with dark backgrounds (e.g. Unity Alpha8/FromGrayScale
    // exported without baking grayscale into alpha) render solid black quads under alpha_blend.
    const lumaAsAlpha = minAlpha >= 250 && minLum < 30 && maxLum > 16;
    const monoAlphaMask = lumaAsAlpha && maxSpread < 24;
    return { lumaAsAlpha, monoAlphaMask };
  } catch {
    return { lumaAsAlpha: false, monoAlphaMask: false };
  }
}

function getOrCreateVfxTexMeta(tex: THREE.Texture, readyDefault = true): VfxTexMeta {
  let meta = vfxTexMetaCache.get(tex);
  if (!meta) {
    meta = { ready: readyDefault, failed: false, lumaAsAlpha: false, monoAlphaMask: false, listeners: [] };
    vfxTexMetaCache.set(tex, meta);
  }
  return meta;
}

function subscribeVfxTexMeta(tex: THREE.Texture, cb: (meta: VfxTexMeta) => void): void {
  const meta = getOrCreateVfxTexMeta(tex, true);
  cb(meta);
  if (!meta.ready) {
    meta.listeners.push(cb);
  }
}

function loadVfxTexture(url?: string): THREE.Texture {
  if (!url) return getWhiteTex();
  const resolved = resolveVfxAssetUrl(url);
  const cached = vfxTexCache.get(resolved);
  if (cached) return cached;
  let resolveReady!: () => void;
  const ready = new Promise<void>((res) => {
    resolveReady = res;
  });
  let texRef: THREE.Texture | null = null;
  const tex = vfxTexLoader.load(
    resolved,
    () => {
      if (texRef) {
        const meta = getOrCreateVfxTexMeta(texRef, false);
        const inspected = inspectVfxTextureAlpha(texRef);
        meta.ready = true;
        meta.lumaAsAlpha = inspected.lumaAsAlpha;
        meta.monoAlphaMask = inspected.monoAlphaMask;
        const cbs = meta.listeners.splice(0, meta.listeners.length);
        for (const cb of cbs) cb(meta);
      }
      resolveReady();
    },
    undefined,
    () => {
      // Do not permanently poison the texture cache on transient mobile/network failures;
      // fall back to soft radial glow for active materials and allow future casts to retry.
      vfxTexCache.delete(resolved);
      vfxTexReadyCache.delete(resolved);
      if (texRef) {
        const meta = getOrCreateVfxTexMeta(texRef, false);
        meta.ready = true;
        meta.failed = true;
        const cbs = meta.listeners.splice(0, meta.listeners.length);
        for (const cb of cbs) cb(meta);
      }
      resolveReady();
    }
  );
  texRef = tex;
  getOrCreateVfxTexMeta(tex, false);
  tex.flipY = true; // Unity / WebGL bottom-left UV convention
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData._sharedCachedAsset = true;
  vfxTexCache.set(resolved, tex);
  vfxTexReadyCache.set(resolved, ready);
  return tex;
}

export async function preloadJyx2VfxPrefabAssets(
  def: Jyx2VfxPrefabDef,
  timeoutMs = 2500
): Promise<void> {
  const tasks: Array<Promise<unknown>> = [];
  const queueMat = (mat?: Jyx2VfxMaterialData) => {
    if (!mat) return;
    for (const u of [mat.mainTexUrl, mat.noiseTexUrl, mat.maskTexUrl, mat.emissionTexUrl]) {
      if (!u) continue;
      if (isLocalModAssetPath(u)) {
        tasks.push(
          resolveVfxAssetUrlAsync(u).then(() => {
            loadVfxTexture(u);
            return vfxTexReadyCache.get(resolveVfxAssetUrl(u));
          })
        );
      } else {
        loadVfxTexture(u);
        const p = vfxTexReadyCache.get(resolveVfxAssetUrl(u));
        if (p) tasks.push(p);
      }
    }
  };
  for (const em of def.emitters ?? []) {
    queueMat(em.material);
    if (em.renderMode === 4 && em.meshUrl) {
      tasks.push(loadVfxMeshGeometry(em.meshUrl));
    }
  }
  for (const fb of def.flipbooks ?? []) {
    queueMat(fb.material);
  }
  for (const mo of def.meshes ?? []) {
    queueMat(mo.material);
    if (mo.meshUrl) {
      tasks.push(mo.isDragon ? loadDragonScene(mo.meshUrl) : loadVfxMeshGeometry(mo.meshUrl));
    }
  }
  if (tasks.length === 0) return;
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise<void>((r) => setTimeout(r, timeoutMs)),
  ]);
}

interface CachedDragonScene {
  root: THREE.Object3D;
  animations: THREE.AnimationClip[];
  normScale: number;
  morphOrderByMeshName: Map<string, number[]>;
}

// These FBXs provide geometry, transform and morph data only. The effect
// catalog supplies every material, including the dragon's animated shader.
// Keep the manager local to a single request so concurrent FBXs and real
// catalog textures cannot intercept one another's URLs.
function loadEffectFbx(url: string): Promise<THREE.Group> {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(path => path === url ? url
    : 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
  return new FBXLoader(manager).loadAsync(url);
}
const vfxGeoCache = new Map<string, Promise<THREE.BufferGeometry>>();
const vfxDragonSceneCache = new Map<string, Promise<CachedDragonScene>>();

let sharedBillboardGeo: THREE.PlaneGeometry | null = null;
function getBillboardGeometry(): THREE.PlaneGeometry {
  if (!sharedBillboardGeo) {
    sharedBillboardGeo = new THREE.PlaneGeometry(1, 1);
    sharedBillboardGeo.userData._sharedCachedAsset = true;
  }
  return sharedBillboardGeo;
}

function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geos.length === 1) return geos[0];
  let totalVerts = 0;
  for (const g of geos) {
    const pos = g.getAttribute('position');
    if (pos) totalVerts += pos.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  let vOff = 0;
  for (const g of geos) {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    const pos = nonIdx.getAttribute('position');
    if (!pos) continue;
    const norm = nonIdx.getAttribute('normal');
    const uv = nonIdx.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      const i3 = (vOff + i) * 3;
      positions[i3] = pos.getX(i);
      positions[i3 + 1] = pos.getY(i);
      positions[i3 + 2] = pos.getZ(i);
      if (norm) {
        normals[i3] = norm.getX(i);
        normals[i3 + 1] = norm.getY(i);
        normals[i3 + 2] = norm.getZ(i);
      } else {
        normals[i3 + 1] = 1;
      }
      const i2 = (vOff + i) * 2;
      if (uv) {
        uvs[i2] = uv.getX(i);
        uvs[i2 + 1] = uv.getY(i);
      }
    }
    vOff += pos.count;
    if (nonIdx !== g) nonIdx.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  merged.userData._sharedCachedAsset = true;
  return merged;
}

function createBuiltinGeometry(key: string): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  switch (key) {
    case 'builtin:sphere':
      g = new THREE.SphereGeometry(0.5, 16, 12);
      break;
    case 'builtin:cube':
      g = new THREE.BoxGeometry(1, 1, 1);
      break;
    case 'builtin:cylinder':
      g = new THREE.CylinderGeometry(0.5, 0.5, 2, 16);
      break;
    case 'builtin:capsule':
      g = new THREE.CapsuleGeometry(0.5, 1, 8, 12);
      break;
    case 'builtin:plane': {
      g = new THREE.PlaneGeometry(10, 10);
      g.rotateX(-Math.PI / 2);
      break;
    }
    case 'builtin:quad':
    default:
      g = new THREE.PlaneGeometry(1, 1);
      break;
  }
  g.userData._sharedCachedAsset = true;
  return g;
}

function loadVfxMeshGeometry(meshUrl: string): Promise<THREE.BufferGeometry> {
  if (meshUrl.startsWith('builtin:')) {
    const existing = vfxGeoCache.get(meshUrl);
    if (existing) return existing;
    const p = Promise.resolve(createBuiltinGeometry(meshUrl));
    vfxGeoCache.set(meshUrl, p);
    return p;
  }
  const cacheKey = isLocalModAssetPath(meshUrl) ? `local:${getRuntimeAssetContextVersion()}:${meshUrl}` : resolveVfxAssetUrl(meshUrl);
  const existing = vfxGeoCache.get(cacheKey);
  if (existing) return existing;
  const isGlb = /\.(glb|gltf)(?:[?#]|$)/i.test(meshUrl.trim());
  const loadGroupPromise = isGlb
    ? loadNativeModelAsset(meshUrl).then((res) => res.root)
    : resolveVfxAssetUrlAsync(meshUrl).then(loadEffectFbx);
  const p = loadGroupPromise
    .then((group) => {
      group.updateMatrixWorld(true);
      const collected: THREE.BufferGeometry[] = [];
      group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        const cloned = m.geometry.clone();
        // A particle draws the bare mesh. The unit-conversion scale some exporters leave on the node
        // (x100) belongs to the scene object, so it must not reach the geometry.
        const nodeScale = m.matrixWorld.getMaxScaleOnAxis();
        cloned.applyMatrix4(m.matrixWorld);
        if (nodeScale >= 10) cloned.scale(1 / nodeScale, 1 / nodeScale, 1 / nodeScale);
        collected.push(cloned);
      });
      if (collected.length === 0) {
        return createBuiltinGeometry('builtin:quad');
      }
      // FBXLoader keeps the file's own units. Unity imports centimetre files (UnitScaleFactor 1 or
      // 2.54) at 0.01, whatever the mesh size; files without a unit are judged by their size.
      const unit = Number(group.userData?.unitScaleFactor);
      const centimetres = Number.isFinite(unit) && unit > 0 && unit < 10;
      const merged = mergeGeometriesSimple(collected);
      for (const c of collected) {
        if (c !== merged) c.dispose();
      }
      merged.computeBoundingBox();
      if (merged.boundingBox) {
        const sz = new THREE.Vector3();
        merged.boundingBox.getSize(sz);
        const maxDim = Math.max(sz.x, sz.y, sz.z);
        if (centimetres || maxDim > 25) {
          merged.scale(0.01, 0.01, 0.01);
          merged.computeBoundingBox();
          merged.computeBoundingSphere();
        }
      }
      merged.userData._sharedCachedAsset = true;
      return merged;
    })
    .catch((error: unknown) => {
      // A legacy FBX cannot become readable between preload and spawn. Keep
      // its normal quad fallback, but let transient fetch errors retry.
      const unsupported = error instanceof Error && error.message.includes('FBX version not supported');
      if (!unsupported) vfxGeoCache.delete(cacheKey);
      return getBillboardGeometry();
    });
  vfxGeoCache.set(cacheKey, p);
  return p;
}

function loadDragonScene(meshUrl: string): Promise<CachedDragonScene> {
  const cacheKey = isLocalModAssetPath(meshUrl) ? `local:${getRuntimeAssetContextVersion()}:${meshUrl}` : resolveVfxAssetUrl(meshUrl);
  const existing = vfxDragonSceneCache.get(cacheKey);
  if (existing) return existing;
  const p = resolveVfxAssetUrlAsync(meshUrl)
    .then(loadEffectFbx)
    .then((root) => {
    // Protect shared morph-target BufferGeometries & GPU DataArrayTextures from per-cast disposal.
    markSharedModelSubtree(root);

    // Pre-bake 3dsMax Z-up PreRotation (+90° X) and negative X scale once per cached FBX.
    root.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      if (Math.abs(m.rotation.x - Math.PI / 2) < 0.08 || Math.abs(m.rotation.x + Math.PI / 2) < 0.08) {
        m.rotation.set(0, 0, 0);
      }
      if (m.scale.x < 0) {
        m.scale.x = Math.abs(m.scale.x);
      }
    });
    root.updateMatrixWorld(true);

    // Precompute ordered morph indices and normalized scale once instead of scanning 10k+ verts per cast.
    const morphOrderByMeshName = new Map<string, number[]>();
    const worldScaleTmp = new THREE.Vector3();
    let maxMorphDim = 0;
    root.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      m.getWorldScale(worldScaleTmp);
      const wScale = Math.max(
        Math.abs(worldScaleTmp.x),
        Math.abs(worldScaleTmp.y),
        Math.abs(worldScaleTmp.z),
        0.0001
      );
      const dict = m.morphTargetDictionary;
      if (dict && m.morphTargetInfluences) {
        const entries = Object.entries(dict).sort((a, b) => {
          const na = Number(/(\d+)$/.exec(a[0])?.[1] ?? 0);
          const nb = Number(/(\d+)$/.exec(b[0])?.[1] ?? 0);
          return na - nb || a[0].localeCompare(b[0]);
        });
        const orderedIndices = entries.map((e) => e[1]);
        if (orderedIndices.length > 0) {
          morphOrderByMeshName.set(m.name, orderedIndices);
          const midIdx = orderedIndices[Math.floor(orderedIndices.length * 0.45)];
          const posAttr = (m.geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined)?.[midIdx];
          if (posAttr) {
            const b = new THREE.Box3().setFromBufferAttribute(posAttr);
            const sz = new THREE.Vector3();
            b.getSize(sz);
            maxMorphDim = Math.max(maxMorphDim, sz.x * wScale, sz.y * wScale, sz.z * wScale);
          }
        }
      }
    });

    let normScale = 1;
    if (maxMorphDim > 45) {
      normScale *= 0.01;
      maxMorphDim *= 0.01;
    }
    if (maxMorphDim > 6.5) {
      normScale *= 5.4 / maxMorphDim;
    } else if (maxMorphDim > 0.001 && maxMorphDim < 1.2) {
      normScale *= 3.5 / maxMorphDim;
    }

    return { root, animations: root.animations ?? [], normScale, morphOrderByMeshName };
  });
  vfxDragonSceneCache.set(cacheKey, p);
  return p;
}

// ============================================================================
// 1:1 Custom GLSL Shaders (Hovl / CartoonFX / SwordSlash / Dissolve / Dragon)
// ============================================================================

const INSTANCED_VFX_VERT = /* glsl */ `
  attribute vec4 aInstanceColor;
  attribute vec4 aInstanceUvRect;
  attribute float aInstanceLifeT;

  varying vec2 vUv;
  varying vec4 vColor;
  varying vec4 vUvRect;
  varying float vLifeT;

  void main() {
    vUv = uv;
    vColor = aInstanceColor;
    vUvRect = aInstanceUvRect;
    vLifeT = aInstanceLifeT;
    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SINGLE_MESH_VFX_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vColor;
  varying vec4 vUvRect;
  varying float vLifeT;
  uniform vec4 uPartColor;
  uniform vec4 uUvRect;
  uniform float uLifeT;

  void main() {
    vUv = uv;
    vColor = uPartColor;
    vUvRect = uUvRect;
    vLifeT = uLifeT;
    vec4 mvPos = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      mvPos = instanceMatrix * mvPos;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * mvPos;
  }
`;

const VFX_FRAG = /* glsl */ `
  precision mediump float;

  uniform sampler2D uMainTex;
  uniform sampler2D uNoiseTex;
  uniform sampler2D uMaskTex;
  uniform float uHasMainTex;
  uniform float uHasNoiseTex;
  uniform float uHasMaskTex;
  uniform float uMainReady;
  uniform float uMainLumaAlpha;
  uniform float uMainMonoMask;
  uniform float uNoiseReady;
  uniform float uNoiseLumaAlpha;
  uniform vec4 uMainST;
  uniform vec4 uNoiseST;
  uniform vec4 uSpeedUV;
  uniform vec4 uTintColor;
  uniform vec4 uAddColor;
  uniform vec3 uOverrideTint;
  uniform float uUseOverrideTint;
  uniform float uEmission;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uShaderMode; // 0=add, 1=add_alpha8, 2=alpha_blend, 3=sword_slash, 4=dissolve
  uniform float uUseCenterGlow;

  varying vec2 vUv;
  varying vec4 vColor;
  varying vec4 vUvRect;
  varying float vLifeT;

  void main() {
    if (uHasMainTex > 0.5 && uMainReady < 0.5) discard;
    vec2 tileUv = vUv * vUvRect.zw + vUvRect.xy;
    vec2 mainUv = tileUv * uMainST.xy + uMainST.zw + uSpeedUV.xy * uTime;
    vec2 noiseUv = vUv * uNoiseST.xy + uNoiseST.zw + uSpeedUV.zw * uTime;

    vec4 mainSample;
    if (uHasMainTex > 0.5) {
      mainSample = texture2D(uMainTex, mainUv);
    } else {
      // Unity Default-Particle soft radial glow instead of hard-edged white square
      float rd = clamp(1.0 - length(vUv - vec2(0.5)) * 2.0, 0.0, 1.0);
      float soft = rd * rd;
      mainSample = vec4(1.0, 1.0, 1.0, soft);
    }
    vec4 noiseSample = (uHasNoiseTex > 0.5 && uNoiseReady > 0.5) ? texture2D(uNoiseTex, noiseUv) : vec4(1.0);
    float maskVal = uHasMaskTex > 0.5 ? texture2D(uMaskTex, vUv).r : 1.0;

    float mainLuma = max(mainSample.r, max(mainSample.g, mainSample.b));
    float mainAlpha = uMainLumaAlpha > 0.5 ? mainLuma : mainSample.a;
    vec3 mainRgb = uMainMonoMask > 0.5 ? vec3(1.0) : mainSample.rgb;
    float noiseLuma = max(noiseSample.r, max(noiseSample.g, noiseSample.b));
    float noiseAlpha = uNoiseLumaAlpha > 0.5 ? noiseLuma : noiseSample.a;

    vec4 tint = uTintColor;
    if (uUseOverrideTint > 0.5) {
      tint.rgb = mix(tint.rgb, uOverrideTint, 0.72);
    }

    vec3 rgb;
    float alpha;

    if (uShaderMode > 4.5) {
      // Heat-wave distortion shimmer / refractive air ripple (#1564)
      vec2 centered = vUv - vec2(0.5);
      float r = length(centered) * 2.0;
      float radialMask = clamp(1.0 - smoothstep(0.35, 1.0, r), 0.0, 1.0);
      float ripple1 = sin(r * 16.0 - uTime * 9.0 + noiseSample.r * 5.0) * 0.5 + 0.5;
      float ripple2 = sin((vUv.y * 22.0 - uTime * 6.5) + cos(vUv.x * 14.0 + uTime * 4.0) * 1.4) * 0.5 + 0.5;
      float band = mix(ripple1, ripple2, 0.55) * radialMask;
      vec3 shimmerCol = mix(tint.rgb, uAddColor.rgb + vec3(0.95, 0.78, 0.52), 0.45) * vColor.rgb;
      rgb = shimmerCol * (0.45 + band * 0.95) * uEmission;
      alpha = clamp(band * mainAlpha * tint.a * vColor.a * maskVal * uOpacity * 0.58, 0.0, 0.78);
    } else if (uShaderMode > 0.5 && uShaderMode < 1.5) {
      // CFXM_MobileParticleAdd_Alpha8: monochrome mask tinted by vertex & tint color
      // Note: THREE.AdditiveBlending uses SRC_ALPHA * rgb + DST, so do NOT pre-multiply rgb by alpha!
      float lum = max(mainAlpha, dot(mainSample.rgb, vec3(0.3333)));
      rgb = vColor.rgb * tint.rgb * uEmission;
      alpha = clamp(lum * vColor.a * tint.a * maskVal * uOpacity, 0.0, 1.0);
    } else if (uShaderMode > 3.5) {
      // DissolveNoise (AlphaBlend)
      float n = dot(noiseSample.rgb, vec3(0.3333));
      float cutoff = vLifeT * 0.92;
      float edge = smoothstep(cutoff - 0.12, cutoff + 0.08, n);
      float glowRim = smoothstep(cutoff - 0.05, cutoff + 0.06, n) - smoothstep(cutoff + 0.06, cutoff + 0.22, n);
      rgb = (mainRgb * tint.rgb * vColor.rgb + uAddColor.rgb * glowRim * 1.8) * uEmission;
      alpha = clamp(mainAlpha * edge * tint.a * vColor.a * maskVal * uOpacity, 0.0, 1.0);
    } else if (uShaderMode > 2.5) {
      // Hovl SwordSlash (Additive; Unity _TintColor defaults to 0.5 = 1.0x via 2x factor)
      float trail = max(mainSample.r, dot(mainSample.rgb, vec3(0.3333))) * mainAlpha;
      vec3 baseCol = mainSample.rgb * noiseSample.rgb * (tint.rgb * 2.0) * vColor.rgb;
      rgb = (baseCol + uAddColor.rgb * trail * 0.9) * uEmission;
      alpha = clamp(max(mainAlpha, trail) * noiseAlpha * (tint.a * 2.0) * vColor.a * maskVal * uOpacity, 0.0, 1.0);
    } else if (uShaderMode > 1.5) {
      // AlphaBlend
      float shapeMask = mainAlpha * noiseAlpha;
      rgb = (mainRgb * noiseSample.rgb * tint.rgb * vColor.rgb + uAddColor.rgb * shapeMask * 0.35) * uEmission;
      alpha = clamp(shapeMask * tint.a * vColor.a * maskVal * uOpacity, 0.0, 1.0);
    } else {
      // Additive (Hovl Add_CenterGlow / Particles Additive)
      // THREE.AdditiveBlending already multiplies rgb by alpha; keep rgb un-premultiplied!
      float texLum = max(mainSample.a, dot(mainSample.rgb, vec3(0.3333)));
      vec3 baseCol = mainSample.rgb * noiseSample.rgb * tint.rgb * vColor.rgb;
      if (uUseCenterGlow > 0.5) {
        float cDist = length(vUv - vec2(0.5)) * 2.0;
        float glow = clamp(1.0 - cDist, 0.0, 1.0);
        baseCol += baseCol * glow * 0.65;
      }
      alpha = clamp(mainSample.a * noiseSample.a * tint.a * vColor.a * maskVal * uOpacity, 0.0, 1.0);
      rgb = (baseCol + uAddColor.rgb * texLum * 0.35) * uEmission;
    }

    if (alpha < 0.008) discard;
    gl_FragColor = vec4(rgb, alpha);
  }
`;

function shaderKindToMode(kind: Jyx2VfxMaterialData['shaderKind']): number {
  switch (kind) {
    case 'add_alpha8':
      return 1;
    case 'alpha_blend':
      return 2;
    case 'sword_slash':
      return 3;
    case 'dissolve':
      return 4;
    case 'distortion':
      return 5;
    case 'add':
    default:
      return 0;
  }
}

function createVfxShaderMaterial(
  mat: Jyx2VfxMaterialData,
  instanced: boolean,
  overrideHex?: string
): THREE.ShaderMaterial {
  const mode = shaderKindToMode(mat.shaderKind);
  const isAdditive = mode === 0 || mode === 1 || mode === 3;
  const overrideColor = new THREE.Color(1, 1, 1);
  let useOverride = 0;
  if (overrideHex) {
    try {
      overrideColor.set(overrideHex);
      useOverride = 1;
    } catch {
      useOverride = 0;
    }
  }

  const mainTex = loadVfxTexture(mat.mainTexUrl);
  const noiseTex = loadVfxTexture(mat.noiseTexUrl ?? mat.emissionTexUrl);
  const maskTex = loadVfxTexture(mat.maskTexUrl);

  const uniforms: Record<string, THREE.IUniform> = {
    uMainTex: { value: mainTex },
    uNoiseTex: { value: noiseTex },
    uMaskTex: { value: maskTex },
    uHasMainTex: { value: mat.mainTexUrl ? 1 : 0 },
    uHasNoiseTex: { value: mat.noiseTexUrl || mat.emissionTexUrl ? 1 : 0 },
    uHasMaskTex: { value: mat.maskTexUrl ? 1 : 0 },
    uMainReady: { value: mat.mainTexUrl ? 0 : 1 },
    uMainLumaAlpha: { value: 0 },
    uMainMonoMask: { value: 0 },
    uNoiseReady: { value: mat.noiseTexUrl || mat.emissionTexUrl ? 0 : 1 },
    uNoiseLumaAlpha: { value: 0 },
    uMainST: {
      value: new THREE.Vector4(
        mat.mainScale?.[0] ?? 1,
        mat.mainScale?.[1] ?? 1,
        mat.mainOffset?.[0] ?? 0,
        mat.mainOffset?.[1] ?? 0
      ),
    },
    uNoiseST: {
      value: new THREE.Vector4(
        mat.noiseScale?.[0] ?? 1,
        mat.noiseScale?.[1] ?? 1,
        mat.noiseOffset?.[0] ?? 0,
        mat.noiseOffset?.[1] ?? 0
      ),
    },
    uSpeedUV: {
      value: new THREE.Vector4(
        mat.speedUV?.[0] ?? 0,
        mat.speedUV?.[1] ?? 0,
        mat.speedUV?.[2] ?? 0,
        mat.speedUV?.[3] ?? 0
      ),
    },
    uTintColor: {
      value: new THREE.Vector4(
        mat.tintColor[0],
        mat.tintColor[1],
        mat.tintColor[2],
        mat.tintColor[3]
      ),
    },
    uAddColor: {
      value: new THREE.Vector4(
        mat.addColor?.[0] ?? 0,
        mat.addColor?.[1] ?? 0,
        mat.addColor?.[2] ?? 0,
        mat.addColor?.[3] ?? 0
      ),
    },
    uOverrideTint: { value: overrideColor },
    uUseOverrideTint: { value: useOverride },
    uEmission: { value: Math.max(0.5, Math.min(4.5, mat.emission)) },
    uOpacity: { value: mat.opacity ?? 1.0 },
    uTime: { value: 0 },
    uShaderMode: { value: mode },
    uUseCenterGlow: { value: mat.useCenterGlow ? 1 : 0 },
  };

  if (!instanced) {
    uniforms.uPartColor = { value: new THREE.Vector4(1, 1, 1, 1) };
    uniforms.uUvRect = { value: new THREE.Vector4(0, 0, 1, 1) };
    uniforms.uLifeT = { value: 0 };
  }

  const shaderMat = new THREE.ShaderMaterial({
    vertexShader: instanced ? INSTANCED_VFX_VERT : SINGLE_MESH_VFX_VERT,
    fragmentShader: VFX_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: isAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  if (mat.mainTexUrl) {
    subscribeVfxTexMeta(mainTex, (meta) => {
      if (meta.failed) {
        // Fall back to soft radial glow shader branch instead of solid white square or invisible discard.
        uniforms.uHasMainTex.value = 0;
        uniforms.uMainReady.value = 1;
        return;
      }
      uniforms.uMainReady.value = meta.ready ? 1 : 0;
      uniforms.uMainLumaAlpha.value = meta.lumaAsAlpha ? 1 : 0;
      uniforms.uMainMonoMask.value = meta.monoAlphaMask ? 1 : 0;
    });
  }
  if (mat.noiseTexUrl || mat.emissionTexUrl) {
    subscribeVfxTexMeta(noiseTex, (meta) => {
      uniforms.uNoiseReady.value = meta.ready && !meta.failed ? 1 : 0;
      uniforms.uNoiseLumaAlpha.value = meta.lumaAsAlpha ? 1 : 0;
    });
  }
  return shaderMat;
}

/**
 * Builds a tiny hidden warmup group covering every VFX & GhostShadow shader permutation
 * so the battle loading pass can prepare them before the first cast.
 */
export function createVfxShaderWarmupGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Jyx2VfxShaderWarmup';
  group.scale.setScalar(0.0001);
  group.position.set(0, -9999, 0);

  const dummyQuad = getBillboardGeometry();
  const makeMat = (shaderKind: Jyx2VfxMaterialData['shaderKind'], instanced: boolean) =>
    createVfxShaderMaterial({ shaderKind, tintColor: [1, 1, 1, 1], emission: 1 }, instanced);

  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = dummyQuad.index;
  instGeo.setAttribute('position', dummyQuad.getAttribute('position'));
  instGeo.setAttribute('uv', dummyQuad.getAttribute('uv'));
  // Must match INSTANCED_VFX_VERT attribute names exactly so driver shader compile warms up cleanly.
  instGeo.setAttribute('aInstanceColor', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1, 1]), 4));
  instGeo.setAttribute('aInstanceUvRect', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 1, 1]), 4));
  instGeo.setAttribute('aInstanceLifeT', new THREE.InstancedBufferAttribute(new Float32Array([0.5]), 1));

  const warmupKinds: Array<Jyx2VfxMaterialData['shaderKind']> = [
    'add',
    'add_alpha8',
    'alpha_blend',
    'sword_slash',
    'dissolve',
    'distortion',
  ];
  for (const kind of warmupKinds) {
    const mInst = new THREE.InstancedMesh(instGeo, makeMat(kind, true), 1);
    mInst.frustumCulled = false;
    group.add(mInst);

    const mSingle = new THREE.Mesh(dummyQuad, makeMat(kind, false));
    mSingle.frustumCulled = false;
    group.add(mSingle);
  }

  const mFlipbookBatch = new THREE.InstancedMesh(dummyQuad, makeMat('add', false), 1);
  mFlipbookBatch.frustumCulled = false;
  group.add(mFlipbookBatch);

  const mGhostDepth = new THREE.Mesh(dummyQuad, createGhostDepthMaterial(THREE.FrontSide, 'WarmupGhostDepth'));
  mGhostDepth.frustumCulled = false;
  group.add(mGhostDepth);

  const mGhostRim = new THREE.Mesh(
    dummyQuad,
    createGhostShadowMaterial({ name: 'WarmupGhostShadow', rimColor: '#38bdf8', rimIntensity: 0.4, alpha: 0.5 })
  );
  mGhostRim.frustumCulled = false;
  group.add(mGhostRim);

  return group;
}

// ============================================================================
// Shuriken Curve / Gradient Evaluators
// ============================================================================

function randRange(r: [number, number]): number {
  return r[0] === r[1] ? r[0] : r[0] + Math.random() * (r[1] - r[0]);
}

function evalCurve(keys: Array<[number, number]> | undefined, t: number): number {
  if (!keys || keys.length === 0) return 1;
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a[0] && t <= b[0]) {
      const span = Math.max(0.0001, b[0] - a[0]);
      const f = (t - a[0]) / span;
      return a[1] + (b[1] - a[1]) * f;
    }
  }
  return last[1];
}

function evalGradient(
  grad: Jyx2VfxColorGradient | undefined,
  t: number,
  out: [number, number, number, number]
): void {
  if (!grad) {
    out[0] = 1;
    out[1] = 1;
    out[2] = 1;
    out[3] = 1;
    return;
  }
  const cKeys = grad.colorKeys;
  if (cKeys.length === 0) {
    out[0] = 1;
    out[1] = 1;
    out[2] = 1;
  } else if (t <= cKeys[0][0]) {
    out[0] = cKeys[0][1];
    out[1] = cKeys[0][2];
    out[2] = cKeys[0][3];
  } else if (t >= cKeys[cKeys.length - 1][0]) {
    const k = cKeys[cKeys.length - 1];
    out[0] = k[1];
    out[1] = k[2];
    out[2] = k[3];
  } else {
    for (let i = 0; i < cKeys.length - 1; i++) {
      const a = cKeys[i];
      const b = cKeys[i + 1];
      if (t >= a[0] && t <= b[0]) {
        const f = (t - a[0]) / Math.max(0.0001, b[0] - a[0]);
        out[0] = a[1] + (b[1] - a[1]) * f;
        out[1] = a[2] + (b[2] - a[2]) * f;
        out[2] = a[3] + (b[3] - a[3]) * f;
        break;
      }
    }
  }
  const aKeys = grad.alphaKeys;
  if (aKeys.length === 0) {
    out[3] = 1;
  } else if (t <= aKeys[0][0]) {
    out[3] = aKeys[0][1];
  } else if (t >= aKeys[aKeys.length - 1][0]) {
    out[3] = aKeys[aKeys.length - 1][1];
  } else {
    for (let i = 0; i < aKeys.length - 1; i++) {
      const a = aKeys[i];
      const b = aKeys[i + 1];
      if (t >= a[0] && t <= b[0]) {
        const f = (t - a[0]) / Math.max(0.0001, b[0] - a[0]);
        out[3] = a[1] + (b[1] - a[1]) * f;
        break;
      }
    }
  }
}

// ============================================================================
// Runtime Particle Emitter
// ============================================================================

interface SimParticle {
  alive: boolean;
  age: number;
  lifetime: number;
  px: number;
  py: number;
  pz: number;
  ox: number;
  oy: number;
  oz: number;
  vx: number;
  vy: number;
  vz: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  r: number;
  g: number;
  b: number;
  a: number;
  startFrame: number;
}

const TMP_MAT = new THREE.Matrix4();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SCALE = new THREE.Vector3();
const TMP_EULER = new THREE.Euler();
const TMP_DIR = new THREE.Vector3();
const TMP_CAM_FWD = new THREE.Vector3();
const TMP_RIGHT = new THREE.Vector3();
const TMP_UP = new THREE.Vector3();
const TMP_BASIS = new THREE.Matrix4();
const TMP_Z_AXIS = new THREE.Vector3(0, 0, 1);
const TMP_INV_EMITTER_QUAT = new THREE.Quaternion();
const TMP_CAM_LOCAL_QUAT = new THREE.Quaternion();
const TMP_SPIN_QUAT = new THREE.Quaternion();
const TMP_SHAPE_QUAT = new THREE.Quaternion();
const TMP_SHAPE_VEC = new THREE.Vector3();
const TMP_ZERO_MAT = new THREE.Matrix4().makeScale(0, 0, 0);
const TMP_GRAD: [number, number, number, number] = [1, 1, 1, 1];
const HORIZ_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

class RuntimeShurikenEmitter {
  public readonly data: Jyx2VfxParticleEmitterData;
  public readonly group: THREE.Group;
  private mesh: THREE.InstancedMesh;
  private material: THREE.ShaderMaterial;
  private colorAttr: THREE.InstancedBufferAttribute;
  private uvRectAttr: THREE.InstancedBufferAttribute;
  private lifeAttr: THREE.InstancedBufferAttribute;
  private particles: SimParticle[];
  private maxCount: number;
  private simTime = 0;
  private delaySec: number;
  private emitAccum = 0;
  private burstFired: number[];
  private scaleMul: number;
  private disposed = false;
  private readonly localTileOffsets: THREE.Vector3[] | null;
  private readonly perTileCap: number;
  private nextTileCursor = 0;

  private alphaAtten: number;

  constructor(
    data: Jyx2VfxParticleEmitterData,
    scaleMul: number,
    overrideHex?: string,
    particleCountMul = 1,
    multiTileDensity = 1,
    private readonly particleDensity = 1,
    tileOffsets?: readonly THREE.Vector3[]
  ) {
    this.data = data;
    // Cap giant ambient flash sprites (e.g. EffectsPackage Point2=28m) & soften additive stacking on multi-tile AoE
    const maxRawSz = Math.max(data.startSize[0], data.startSize[1]);
    const isOversizedGlow =
      data.renderMode !== 4 &&
      maxRawSz >= 10 &&
      Boolean(data.material.mainTexUrl?.toLowerCase().includes('point'));
    const effScale = isOversizedGlow ? Math.min(scaleMul, 0.38) : scaleMul;
    this.scaleMul = effScale;
    this.alphaAtten =
      data.material.shaderKind === 'add' || data.material.shaderKind === 'add_alpha8'
        ? (isOversizedGlow ? 0.35 : 1.0) / Math.sqrt(Math.max(1, multiTileDensity))
        : 1.0;
    this.delaySec = randRange(data.startDelay);
    this.burstFired = data.bursts.map(() => 0);

    this.group = new THREE.Group();
    this.group.name = data.name;
    this.group.position.set(
      data.localPos[0] * scaleMul,
      data.localPos[1] * scaleMul,
      data.localPos[2] * scaleMul
    );
    this.group.quaternion.set(
      data.localRot[0],
      data.localRot[1],
      data.localRot[2],
      data.localRot[3]
    );
    this.group.scale.set(data.localScale[0], data.localScale[1], data.localScale[2]);

    if (tileOffsets && tileOffsets.length > 1) {
      const invLocalQuat = this.group.quaternion.clone().invert();
      const invSx = Math.abs(this.group.scale.x) > 1e-4 ? 1 / this.group.scale.x : 1;
      const invSy = Math.abs(this.group.scale.y) > 1e-4 ? 1 / this.group.scale.y : 1;
      const invSz = Math.abs(this.group.scale.z) > 1e-4 ? 1 / this.group.scale.z : 1;
      this.localTileOffsets = tileOffsets.map((off) => {
        const v = off.clone().applyQuaternion(invLocalQuat);
        v.x *= invSx;
        v.y *= invSy;
        v.z *= invSz;
        return v;
      });
    } else {
      this.localTileOffsets = null;
    }

    const rawBurstSum = data.bursts.reduce(
      (sum, b) => sum + Math.max(0, b.maxCount) * Math.max(1, b.cycles),
      0
    );
    const effectiveMaxParticles =
      data.rateOverTime <= 0
        ? Math.min(data.maxParticles, Math.max(1, rawBurstSum))
        : data.maxParticles;

    const tileCount = this.localTileOffsets ? this.localTileOffsets.length : 1;
    this.perTileCap = Math.max(
      1,
      Math.round(
        (Math.min(180, effectiveMaxParticles * Math.max(0.25, Math.min(2, particleCountMul))) *
          particleDensity) /
          // An area layer spawns this emitter on every tile: shrink each pool so a 9x9 cast does not
          // allocate a quarter million particles in one frame.
          Math.sqrt(Math.max(1, multiTileDensity))
      )
    );
    this.maxCount =
      tileCount > 1
        ? Math.max(
            tileCount,
            Math.min(Math.round(640 * particleDensity), this.perTileCap * tileCount)
          )
        : this.perTileCap;

    this.particles = [];
    for (let i = 0; i < this.maxCount; i++) {
      this.particles.push({
        alive: false,
        age: 0,
        lifetime: 1,
        px: 0,
        py: 0,
        pz: 0,
        ox: 0,
        oy: 0,
        oz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        rx: 0,
        ry: 0,
        rz: 0,
        avx: 0,
        avy: 0,
        avz: 0,
        r: 1,
        g: 1,
        b: 1,
        a: 1,
        startFrame: 0,
      });
    }

    this.material = createVfxShaderMaterial(data.material, true, overrideHex);
    if (data.renderMode === 2) {
      // Prevent Z-fighting for horizontal ground crack decals (#1564)
      this.material.polygonOffset = true;
      this.material.polygonOffsetFactor = -2;
      this.material.polygonOffsetUnits = -2;
    }
    const initialGeo = getBillboardGeometry().clone();
    this.colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxCount * 4), 4);
    this.uvRectAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxCount * 4), 4);
    this.lifeAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxCount), 1);
    initialGeo.setAttribute('aInstanceColor', this.colorAttr);
    initialGeo.setAttribute('aInstanceUvRect', this.uvRectAttr);
    initialGeo.setAttribute('aInstanceLifeT', this.lifeAttr);

    this.mesh = new THREE.InstancedMesh(initialGeo, this.material, this.maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20 + Math.max(-10, Math.min(20, data.sortingOrder));
    this.mesh.count = 0;
    this.mesh.visible = false;
    for (let i = 0; i < this.maxCount; i++) {
      this.mesh.setMatrixAt(i, TMP_ZERO_MAT);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.mesh);

    // If RenderMode.Mesh (4), asynchronously swap in the real FBX / built-in geometry!
    if (data.renderMode === 4 && data.meshUrl) {
      void loadVfxMeshGeometry(data.meshUrl).then((realGeo) => {
        if (this.disposed) return;
        const cloned = realGeo.clone();
        cloned.setAttribute('aInstanceColor', this.colorAttr);
        cloned.setAttribute('aInstanceUvRect', this.uvRectAttr);
        cloned.setAttribute('aInstanceLifeT', this.lifeAttr);
        const oldGeo = this.mesh.geometry;
        this.mesh.geometry = cloned;
        oldGeo.dispose();
      });
    }
  }

  private spawnOne(tileIdx = -1): void {
    let slot: SimParticle | null = null;
    for (let i = 0; i < this.particles.length; i++) {
      if (!this.particles[i].alive) {
        slot = this.particles[i];
        break;
      }
    }
    if (!slot) return;
    const d = this.data;

    let px = 0;
    let py = 0;
    let pz = 0;
    let dx = 0;
    let dy = 0;
    let dz = 1;

    const sh = d.shape;
    if (sh) {
      const r = Math.max(0.001, sh.radius);
      const thick = sh.radiusThickness ?? 1;
      const rad = r * (1 - thick + Math.random() * thick);
      if (sh.type === 0 || sh.type === 2) {
        // Sphere / Hemisphere
        const u = Math.random();
        const v = Math.random();
        const theta = u * Math.PI * 2;
        const cosPhi = sh.type === 2 ? Math.random() : 2 * v - 1;
        const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
        dx = sinPhi * Math.cos(theta);
        dy = sinPhi * Math.sin(theta);
        dz = cosPhi;
        px = dx * rad;
        py = dy * rad;
        pz = dz * rad;
      } else if (sh.type === 4) {
        // Cone (+Z forward in Unity Shuriken)
        const arcRad = ((sh.arc || 360) * Math.PI) / 180;
        const theta = Math.random() * arcRad;
        const coneRad = ((sh.angle ?? 25) * Math.PI) / 180;
        const radial = Math.random() * rad;
        px = Math.cos(theta) * radial;
        py = Math.sin(theta) * radial;
        pz = 0;
        const tilt = (radial / Math.max(0.001, r)) * coneRad;
        dx = Math.sin(tilt) * Math.cos(theta);
        dy = Math.sin(tilt) * Math.sin(theta);
        dz = Math.cos(tilt);
      } else if (sh.type === 5) {
        // Box
        px = (Math.random() - 0.5) * sh.scale[0];
        py = (Math.random() - 0.5) * sh.scale[1];
        pz = (Math.random() - 0.5) * sh.scale[2];
        dx = 0;
        dy = 0;
        dz = 1;
      } else if (sh.type === 10) {
        // Circle (XY plane)
        const arcRad = ((sh.arc || 360) * Math.PI) / 180;
        const theta = Math.random() * arcRad;
        dx = Math.cos(theta);
        dy = Math.sin(theta);
        dz = 0;
        px = dx * rad;
        py = dy * rad;
        pz = 0;
      } else if (sh.type === 12) {
        // Edge
        px = (Math.random() * 2 - 1) * r;
        py = 0;
        pz = 0;
        dx = 0;
        dy = 1;
        dz = 0;
      } else {
        const theta = Math.random() * Math.PI * 2;
        dx = Math.cos(theta);
        dy = Math.sin(theta);
        dz = 0;
        px = dx * rad;
        py = dy * rad;
      }
      if (sh.type !== 5) {
        px *= sh.scale[0];
        py *= sh.scale[1];
        pz *= sh.scale[2];
      }
      if (sh.rot[0] || sh.rot[1] || sh.rot[2]) {
        TMP_EULER.set(
          (sh.rot[0] * Math.PI) / 180,
          (sh.rot[1] * Math.PI) / 180,
          (sh.rot[2] * Math.PI) / 180
        );
        TMP_SHAPE_QUAT.setFromEuler(TMP_EULER);
        TMP_SHAPE_VEC.set(px, py, pz).applyQuaternion(TMP_SHAPE_QUAT);
        px = TMP_SHAPE_VEC.x;
        py = TMP_SHAPE_VEC.y;
        pz = TMP_SHAPE_VEC.z;
        TMP_SHAPE_VEC.set(dx, dy, dz).applyQuaternion(TMP_SHAPE_QUAT);
        dx = TMP_SHAPE_VEC.x;
        dy = TMP_SHAPE_VEC.y;
        dz = TMP_SHAPE_VEC.z;
      }
      px += sh.pos[0];
      py += sh.pos[1];
      pz += sh.pos[2];
      if (sh.randomDir > 0.01) {
        const rx = Math.random() * 2 - 1;
        const ry = Math.random() * 2 - 1;
        const rz = Math.random() * 2 - 1;
        const len = Math.hypot(rx, ry, rz) || 1;
        dx = dx * (1 - sh.randomDir) + (rx / len) * sh.randomDir;
        dy = dy * (1 - sh.randomDir) + (ry / len) * sh.randomDir;
        dz = dz * (1 - sh.randomDir) + (rz / len) * sh.randomDir;
        const dl = Math.hypot(dx, dy, dz) || 1;
        dx /= dl;
        dy /= dl;
        dz /= dl;
      }
    }

    const speed = randRange(d.startSpeed) * this.scaleMul;
    slot.alive = true;
    slot.age = 0;
    slot.lifetime = Math.max(0.08, randRange(d.startLifetime));
    slot.px = px * this.scaleMul;
    slot.py = py * this.scaleMul;
    slot.pz = pz * this.scaleMul;
    if (this.localTileOffsets && tileIdx >= 0) {
      const off = this.localTileOffsets[tileIdx % this.localTileOffsets.length];
      slot.ox = off.x;
      slot.oy = off.y;
      slot.oz = off.z;
    } else {
      slot.ox = 0;
      slot.oy = 0;
      slot.oz = 0;
    }
    slot.vx = dx * speed;
    slot.vy = dy * speed;
    slot.vz = dz * speed;

    if (d.startSize3D) {
      slot.sx = randRange([d.startSize3D[0], d.startSize3D[1]]) * this.scaleMul;
      slot.sy = randRange([d.startSize3D[2], d.startSize3D[3]]) * this.scaleMul;
      slot.sz = randRange([d.startSize3D[4], d.startSize3D[5]]) * this.scaleMul;
    } else {
      const s = randRange(d.startSize) * this.scaleMul;
      slot.sx = s;
      slot.sy = s;
      slot.sz = s;
    }

    if (d.startRotation3D) {
      slot.rx = randRange([d.startRotation3D[0], d.startRotation3D[1]]);
      slot.ry = randRange([d.startRotation3D[2], d.startRotation3D[3]]);
      slot.rz = randRange([d.startRotation3D[4], d.startRotation3D[5]]);
    } else {
      slot.rx = 0;
      slot.ry = 0;
      slot.rz = randRange(d.startRotation);
    }

    if (d.rotOverLifetime) {
      slot.avx = randRange(d.rotOverLifetime.x);
      slot.avy = randRange(d.rotOverLifetime.y);
      slot.avz = randRange(d.rotOverLifetime.z);
    } else {
      slot.avx = 0;
      slot.avy = 0;
      slot.avz = 0;
    }

    if (d.startColorB) {
      const mix = Math.random();
      slot.r = d.startColorA[0] + (d.startColorB[0] - d.startColorA[0]) * mix;
      slot.g = d.startColorA[1] + (d.startColorB[1] - d.startColorA[1]) * mix;
      slot.b = d.startColorA[2] + (d.startColorB[2] - d.startColorA[2]) * mix;
      slot.a = d.startColorA[3] + (d.startColorB[3] - d.startColorA[3]) * mix;
    } else {
      slot.r = d.startColorA[0];
      slot.g = d.startColorA[1];
      slot.b = d.startColorA[2];
      slot.a = d.startColorA[3];
    }

    slot.startFrame = d.uvSheet ? randRange(d.uvSheet.startFrame) : 0;
  }

  public update(dt: number, camera?: THREE.Camera, parentWorldQuat?: THREE.Quaternion): boolean {
    if (this.disposed) return false;
    const d = this.data;
    const step = dt * d.simulationSpeed;
    this.simTime += step;
    this.material.uniforms.uTime.value = this.simTime;

    const activeTime = this.simTime - this.delaySec;
    const tileCount = this.localTileOffsets ? this.localTileOffsets.length : 1;
    if (activeTime >= 0) {
      // Bursts
      for (let bIdx = 0; bIdx < d.bursts.length; bIdx++) {
        const b = d.bursts[bIdx];
        while (this.burstFired[bIdx] < b.cycles) {
          const triggerAt = b.time + this.burstFired[bIdx] * b.interval;
          if (activeTime >= triggerAt) {
            // Preserve single-hit marks and small authored bursts at every tier.
            const amount = Math.round(randRange([b.minCount, b.maxCount]));
            const cnt = amount <= 3 ? amount : Math.max(2, Math.round(amount * this.particleDensity));
            if (tileCount > 1) {
              const rawTotal = cnt * tileCount;
              const budgetScale = rawTotal > this.maxCount ? this.maxCount / rawTotal : 1;
              const perTile = Math.max(1, Math.round(cnt * budgetScale));
              const startIdx = this.nextTileCursor;
              for (let t = 0; t < tileCount; t++) {
                const tileIdx = (startIdx + t) % tileCount;
                for (let k = 0; k < perTile; k++) this.spawnOne(tileIdx);
              }
              this.nextTileCursor = (startIdx + 1) % tileCount;
            } else {
              for (let k = 0; k < cnt; k++) this.spawnOne(-1);
            }
            this.burstFired[bIdx]++;
          } else {
            break;
          }
        }
      }
      // Rate over time (non-looping per JYX2 SkillCastHelper.cs:212!)
      if (d.rateOverTime > 0 && activeTime <= Math.min(d.duration, 2.5)) {
        const tileScale =
          tileCount > 1 ? Math.min(tileCount, Math.max(1, this.maxCount / Math.max(1, this.perTileCap))) : 1;
        this.emitAccum +=
          d.rateOverTime * tileScale * step * (d.rateOverTime < 6 ? 1 : this.particleDensity);
        const toEmit = Math.floor(this.emitAccum);
        if (toEmit > 0) {
          this.emitAccum -= toEmit;
          for (let k = 0; k < toEmit; k++) {
            const tileIdx = tileCount > 1 ? this.nextTileCursor++ % tileCount : -1;
            this.spawnOne(tileIdx);
          }
        }
      }
    }

    // Compute inverse of emitter world quaternion so billboard orientations cancel parent rotation cleanly
    if (parentWorldQuat) {
      TMP_INV_EMITTER_QUAT.copy(parentWorldQuat).multiply(this.group.quaternion).invert();
    } else {
      TMP_INV_EMITTER_QUAT.copy(this.group.quaternion).invert();
    }
    if (camera) {
      TMP_CAM_LOCAL_QUAT.copy(TMP_INV_EMITTER_QUAT).multiply(camera.quaternion);
    } else {
      TMP_CAM_LOCAL_QUAT.copy(TMP_INV_EMITTER_QUAT);
    }
    TMP_CAM_FWD.set(0, 0, -1).applyQuaternion(TMP_CAM_LOCAL_QUAT).normalize();

    let writeIdx = 0;
    const gravY = -9.81 * d.gravity * this.scaleMul;
    const uv = d.uvSheet;
    const totalFrames = uv ? uv.tilesX * uv.tilesY : 1;

    for (let i = 0; i < this.maxCount; i++) {
      const p = this.particles[i];
      if (!p.alive) continue;
      p.age += step;
      if (p.age >= p.lifetime) {
        p.alive = false;
        continue;
      }
      const outIdx = writeIdx++;
      const t = Math.min(1, p.age / p.lifetime);

      // Forces & velocity
      p.vy += gravY * step;
      if (d.force) {
        p.vx += d.force.x * this.scaleMul * step;
        p.vy += d.force.y * this.scaleMul * step;
        p.vz += d.force.z * this.scaleMul * step;
      }
      let extraVx = 0;
      let extraVy = 0;
      let extraVz = 0;
      if (d.velocity) {
        extraVx = randRange(d.velocity.x) * this.scaleMul;
        extraVy = randRange(d.velocity.y) * this.scaleMul;
        extraVz = randRange(d.velocity.z) * this.scaleMul;
        if (d.velocity.orbital[1] !== 0) {
          const ang = d.velocity.orbital[1] * step;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const nx = p.px * ca - p.pz * sa;
          const nz = p.px * sa + p.pz * ca;
          p.px = nx;
          p.pz = nz;
        }
        if (d.velocity.radial !== 0) {
          const rLen = Math.hypot(p.px, p.py, p.pz) || 1;
          extraVx += (p.px / rLen) * d.velocity.radial * this.scaleMul;
          extraVy += (p.py / rLen) * d.velocity.radial * this.scaleMul;
          extraVz += (p.pz / rLen) * d.velocity.radial * this.scaleMul;
        }
      }
      if (d.limitVelocity) {
        const curSpd = Math.hypot(p.vx, p.vy, p.vz);
        const maxSpd = d.limitVelocity.speed * this.scaleMul;
        if (curSpd > maxSpd && curSpd > 0.001) {
          const damp = Math.max(0.05, 1 - d.limitVelocity.dampen * Math.min(1, step * 12));
          p.vx *= damp;
          p.vy *= damp;
          p.vz *= damp;
        }
      }

      const effVx = p.vx + extraVx;
      const effVy = p.vy + extraVy;
      const effVz = p.vz + extraVz;
      p.px += effVx * step;
      p.py += effVy * step;
      p.pz += effVz * step;

      p.rx += p.avx * step;
      p.ry += p.avy * step;
      p.rz += p.avz * step;

      const sizeMult = Math.max(0.001, evalCurve(d.sizeOverLifetime, t));
      const sx = p.sx * sizeMult;
      const sy = p.sy * sizeMult;
      const sz = p.sz * sizeMult;

      TMP_POS.set(p.px + p.ox, p.py + p.oy, p.pz + p.oz);

      if (d.renderMode === 4) {
        // Mesh particle
        TMP_EULER.set(p.rx, p.ry, p.rz);
        TMP_QUAT.setFromEuler(TMP_EULER);
        TMP_SCALE.set(sx, sy, sz);
      } else if (d.renderMode === 2) {
        // Horizontal billboard (always flat on WORLD XZ plane, canceling rotated emitter parents!)
        TMP_QUAT.copy(TMP_INV_EMITTER_QUAT).multiply(HORIZ_QUAT);
        if (p.rz !== 0) {
          TMP_SPIN_QUAT.setFromAxisAngle(TMP_Z_AXIS, p.rz);
          TMP_QUAT.multiply(TMP_SPIN_QUAT);
        }
        TMP_SCALE.set(sx, sy, 1);
      } else if (d.renderMode === 1) {
        // Stretched billboard along velocity vector
        const spd = Math.hypot(effVx, effVy, effVz);
        if (spd > 0.01) {
          TMP_DIR.set(effVx / spd, effVy / spd, effVz / spd);
          // Project onto view plane
          TMP_RIGHT.crossVectors(TMP_CAM_FWD, TMP_DIR);
          if (TMP_RIGHT.lengthSq() < 1e-5) {
            TMP_RIGHT.set(1, 0, 0);
          } else {
            TMP_RIGHT.normalize();
          }
          TMP_UP.crossVectors(TMP_DIR, TMP_RIGHT).normalize();
          // PlaneGeometry's local X is width, Y is stretch direction, Z is face normal toward camera
          TMP_BASIS.makeBasis(TMP_RIGHT, TMP_DIR, TMP_UP);
          TMP_QUAT.setFromRotationMatrix(TMP_BASIS);
        } else {
          TMP_QUAT.copy(TMP_CAM_LOCAL_QUAT);
        }
        const stretchLen = Math.max(
          sy * 0.6,
          sy * Math.max(0.5, d.lengthScale) + spd * Math.max(0, d.velocityScale) * 0.22
        );
        TMP_SCALE.set(sx, stretchLen, 1);
      } else {
        // Billboard (0) or Vertical Billboard (3)
        TMP_QUAT.copy(TMP_CAM_LOCAL_QUAT);
        if (p.rz !== 0) {
          TMP_SPIN_QUAT.setFromAxisAngle(TMP_Z_AXIS, -p.rz);
          TMP_QUAT.multiply(TMP_SPIN_QUAT);
        }
        TMP_SCALE.set(sx, sy, 1);
      }

      if (d.pivot[0] !== 0 || d.pivot[1] !== 0 || d.pivot[2] !== 0) {
        TMP_POS.x += d.pivot[0] * sx;
        TMP_POS.y += d.pivot[1] * sy;
        TMP_POS.z += d.pivot[2] * sz;
      }

      TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
      this.mesh.setMatrixAt(outIdx, TMP_MAT);

      // Color over lifetime
      evalGradient(d.colorOverLifetime, t, TMP_GRAD);
      const ci = outIdx * 4;
      this.colorAttr.array[ci] = p.r * TMP_GRAD[0];
      this.colorAttr.array[ci + 1] = p.g * TMP_GRAD[1];
      this.colorAttr.array[ci + 2] = p.b * TMP_GRAD[2];
      this.colorAttr.array[ci + 3] = p.a * TMP_GRAD[3] * this.alphaAtten;

      // UV Texture Sheet Animation (Unity rows go top-to-bottom)
      if (uv && totalFrames > 1) {
        const frameFrac = (p.startFrame + t * uv.frameEnd * uv.cycles) % 1;
        const frameIdx = Math.min(totalFrames - 1, Math.max(0, Math.floor(frameFrac * totalFrames)));
        const col = frameIdx % uv.tilesX;
        const row = Math.floor(frameIdx / uv.tilesX);
        const w = 1 / uv.tilesX;
        const h = 1 / uv.tilesY;
        this.uvRectAttr.array[ci] = col * w;
        this.uvRectAttr.array[ci + 1] = 1 - (row + 1) * h;
        this.uvRectAttr.array[ci + 2] = w;
        this.uvRectAttr.array[ci + 3] = h;
      } else {
        this.uvRectAttr.array[ci] = 0;
        this.uvRectAttr.array[ci + 1] = 0;
        this.uvRectAttr.array[ci + 2] = 1;
        this.uvRectAttr.array[ci + 3] = 1;
      }
      this.lifeAttr.array[outIdx] = t;
    }

    this.mesh.count = writeIdx;
    this.mesh.visible = writeIdx > 0;
    if (writeIdx > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.colorAttr.needsUpdate = true;
      this.uvRectAttr.needsUpdate = true;
      this.lifeAttr.needsUpdate = true;
    }

    const stillEmitting =
      activeTime < 0 ||
      this.burstFired.some((fired, idx) => fired < d.bursts[idx].cycles) ||
      (d.rateOverTime > 0 && activeTime <= Math.min(d.duration, 2.5));
    return writeIdx > 0 || stillEmitting;
  }

  public dispose(): void {
    this.disposed = true;
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

// ============================================================================
// Flipbook (Toon_Explosion_V1) + Standalone Mesh / Golden Dragon
// ============================================================================

interface RuntimeDynamicLight {
  localPos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
}

export interface VfxLightRequest {
  worldPos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
}

interface RuntimeFlipbook {
  data: Jyx2VfxFlipbookData;
  mesh: THREE.Mesh | THREE.InstancedMesh;
  mat: THREE.ShaderMaterial;
  batchedOffsets?: THREE.Vector3[];
  tileScale?: THREE.Vector3;
  alphaAtten: number;
  lightSpec?: RuntimeDynamicLight;
  age: number;
  duration: number;
}

const _fbTmpQuat = new THREE.Quaternion();
const _fbTmpPos = new THREE.Vector3();
const _fbTmpMat = new THREE.Matrix4();

interface RuntimeMeshObj {
  data: Jyx2VfxMeshObjectData;
  holder: THREE.Group;
  mat?: THREE.Material;
  depthMat?: THREE.MeshBasicMaterial;
  mixer?: THREE.AnimationMixer;
  dragonMorphs?: Array<{ mesh: THREE.Mesh; orderedIndices: number[] }>;
  lightSpec?: RuntimeDynamicLight;
  age: number;
  duration: number;
}

// ============================================================================
// Full JYX2 Prefab Runtime Instance
// ============================================================================

export interface SpawnJyx2PrefabOptions {
  fromWorld?: THREE.Vector3;
  rotY?: number;
  isBlockLayer?: boolean;
  multiTileCount?: number;
  scale?: number;
  offset?: { x: number; y: number; z: number };
  duration?: number;
  vfxConfig?: SkillVfxConfig;
  /** Skip flipbook point lights (every tile of an area layer but the first). */
  suppressLight?: boolean;
  /** Multiple world positions batched into a single emitter instanced mesh (when supported). */
  tilePositions?: THREE.Vector3[];
}

export class Jyx2VfxInstance {
  public readonly root: THREE.Group;
  private emitters: RuntimeShurikenEmitter[] = [];
  private flipbooks: RuntimeFlipbook[] = [];
  private meshObjs: RuntimeMeshObj[] = [];
  private age = 0;
  private maxDuration: number;

  /** True once the emitters stopped spawning (particles may still be fading). */
  public get isWindingDown(): boolean {
    return this.age >= this.maxDuration;
  }
  private speedMult: number;
  private disposed = false;

  constructor(
    prefab: Jyx2VfxPrefabDef,
    worldPos: THREE.Vector3,
    opts: SpawnJyx2PrefabOptions = {},
    particleDensity = 1
  ) {
    this.root = new THREE.Group();
    this.root.name = `Jyx2Vfx:${prefab.id}`;

    const cfgScale = opts.vfxConfig?.scale ? Math.max(0.25, Math.min(4, opts.vfxConfig.scale)) : 1;
    const rawScale = (opts.scale ?? 1) * cfgScale;
    // Clamp extreme scales nicely while preserving proportional Unity ScaleParticles (e.g. 10x on 0.05 particles)
    const scaleMul = Math.max(0.15, Math.min(14, rawScale));
    this.speedMult = opts.vfxConfig?.speed ? Math.max(0.25, Math.min(4, opts.vfxConfig.speed)) : 1;
    const countMul = opts.vfxConfig?.particleCount
      ? Math.max(0.35, Math.min(2, opts.vfxConfig.particleCount / 16))
      : 1;
    const overrideHex = opts.vfxConfig?.primaryColor;

    // Facing rotation (SkillCastHelper.cs:191-198):
    // - Cast VFX inherits caster facing (rotY)
    // - Block VFX stays world-aligned unless prefab has RotateBlockParticles (prefab.rotateBlock)
    let rotY = 0;
    if (opts.isBlockLayer) {
      if (prefab.rotateBlock && opts.fromWorld) {
        const dx = worldPos.x - opts.fromWorld.x;
        const dz = worldPos.z - opts.fromWorld.z;
        if (Math.hypot(dx, dz) > 0.05) {
          rotY = Math.atan2(dx, dz);
        } else if (opts.rotY !== undefined) {
          rotY = opts.rotY;
        }
      }
    } else if (opts.rotY !== undefined) {
      rotY = opts.rotY;
    } else if (opts.fromWorld) {
      const dx = worldPos.x - opts.fromWorld.x;
      const dz = worldPos.z - opts.fromWorld.z;
      if (Math.hypot(dx, dz) > 0.05) {
        rotY = Math.atan2(dx, dz);
      }
    }
    this.root.rotation.y = rotY;

    // SkillCastHelper.cs:192: parent.position + offset (world-space offset)
    const off = opts.offset ?? { x: 0, y: 0, z: 0 };
    this.root.position.set(
      worldPos.x + off.x,
      worldPos.y + off.y,
      worldPos.z + off.z
    );

    this.maxDuration = Math.max(
      0.5,
      Math.min(15.0, opts.duration ?? prefab.duration ?? 1.8)
    );

    const tileDensity = opts.isBlockLayer ? Math.max(1, opts.multiTileCount ?? 1) : 1;
    let tileOffsets: THREE.Vector3[] | undefined;
    if (opts.tilePositions && opts.tilePositions.length > 1) {
      const invRootQuat = this.root.quaternion.clone().invert();
      tileOffsets = opts.tilePositions.map((tp) =>
        new THREE.Vector3(tp.x - worldPos.x, tp.y - worldPos.y, tp.z - worldPos.z).applyQuaternion(
          invRootQuat
        )
      );
    }

    // 1. Shuriken particle emitters
    for (const em of prefab.emitters) {
      const runtime = new RuntimeShurikenEmitter(
        em,
        scaleMul,
        overrideHex,
        countMul,
        tileDensity,
        particleDensity,
        tileOffsets
      );
      this.emitters.push(runtime);
      this.root.add(runtime.group);
    }

    // 2. Flipbooks (Toon_Explosion_V1: HTExplosion.cs sets localScale = size directly, ignoring ScaleParticles!)
    // When multiple AoE tiles share the same flipbook (e.g. 九阳神功 explode01), batch them into a single
    // InstancedMesh + ShaderMaterial with gentle alpha attenuation to prevent 25–36x draw call & overdraw spikes.
    if (prefab.flipbooks) {
      let flipbookOffsets = tileOffsets;
      let flipbookScaleBoost = 1;
      if (flipbookOffsets && flipbookOffsets.length > 1) {
        const maxFlipbookTiles = particleDensity < 0.7 ? 6 : 12;
        if (flipbookOffsets.length > maxFlipbookTiles) {
          const picked: THREE.Vector3[] = [];
          // Pick closest-to-center tile first, then evenly stride the remaining tiles.
          let centerIdx = 0;
          let bestD2 = flipbookOffsets[0].lengthSq();
          for (let i = 1; i < flipbookOffsets.length; i++) {
            const d2 = flipbookOffsets[i].lengthSq();
            if (d2 < bestD2) {
              bestD2 = d2;
              centerIdx = i;
            }
          }
          picked.push(flipbookOffsets[centerIdx]);
          const step = flipbookOffsets.length / (maxFlipbookTiles - 1);
          for (let k = 0; k < maxFlipbookTiles - 1 && picked.length < maxFlipbookTiles; k++) {
            const idx = Math.min(flipbookOffsets.length - 1, Math.floor((k + 0.5) * step));
            if (idx !== centerIdx && !picked.includes(flipbookOffsets[idx])) {
              picked.push(flipbookOffsets[idx]);
            }
          }
          for (const p of flipbookOffsets) {
            if (picked.length >= maxFlipbookTiles) break;
            if (!picked.includes(p)) picked.push(p);
          }
          flipbookScaleBoost = Math.min(
            1.18,
            1 + 0.05 * Math.log2(flipbookOffsets.length / picked.length)
          );
          flipbookOffsets = picked;
        }
      }
      const isBatchedFlipbook = Boolean(flipbookOffsets && flipbookOffsets.length > 1);
      const fbCount = isBatchedFlipbook ? flipbookOffsets!.length : Math.max(1, tileDensity);
      const alphaAtten = fbCount > 1 ? Math.max(0.32, Math.min(1, 1 / Math.sqrt(fbCount * 0.45))) : 1;

      for (const fb of prefab.flipbooks) {
        const mat = createVfxShaderMaterial(fb.material, false, overrideHex);
        const sx = fb.size[0] * cfgScale * flipbookScaleBoost;
        const sy = fb.size[1] * cfgScale * flipbookScaleBoost;
        let mesh: THREE.Mesh | THREE.InstancedMesh;
        let tileScale: THREE.Vector3 | undefined;
        if (isBatchedFlipbook && flipbookOffsets) {
          const inst = new THREE.InstancedMesh(getBillboardGeometry(), mat, flipbookOffsets.length);
          tileScale = new THREE.Vector3(sx, sy, 1);
          _fbTmpQuat.identity();
          for (let i = 0; i < flipbookOffsets.length; i++) {
            const o = flipbookOffsets[i];
            _fbTmpPos.set(o.x, o.y + 0.25, o.z);
            _fbTmpMat.compose(_fbTmpPos, _fbTmpQuat, tileScale);
            inst.setMatrixAt(i, _fbTmpMat);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.frustumCulled = false;
          inst.renderOrder = 25;
          mesh = inst;
        } else {
          mesh = new THREE.Mesh(getBillboardGeometry(), mat);
          mesh.scale.set(sx, sy, 1);
          mesh.position.y = 0.25;
          mesh.renderOrder = 25;
        }
        this.root.add(mesh);
        let lightSpec: RuntimeDynamicLight | undefined;
        if (fb.lightColor && !opts.suppressLight) {
          lightSpec = {
            localPos: new THREE.Vector3(0, 0.6, 0),
            color: new THREE.Color(fb.lightColor[0], fb.lightColor[1], fb.lightColor[2]),
            intensity: 0,
            distance: (fb.lightRange ?? 8) * Math.min(2, cfgScale),
          };
        }
        const dur = fb.frameCount / Math.max(1, fb.fps);
        this.flipbooks.push({
          data: fb,
          mesh,
          mat,
          batchedOffsets: isBatchedFlipbook ? flipbookOffsets : undefined,
          tileScale,
          alphaAtten,
          lightSpec,
          age: 0,
          duration: dur,
        });
        this.maxDuration = Math.max(this.maxDuration, dur);
      }
    }

    // 3. Standalone meshes & DragonVFX (降龙十八掌 golden flying dragon!)
    if (prefab.meshes) {
      for (const mo of prefab.meshes) {
        const holder = new THREE.Group();
        const meshScale = mo.isDragon ? Math.min(2.2, Math.max(0.5, scaleMul)) : scaleMul;
        holder.position.set(
          mo.localPos[0] * meshScale,
          mo.localPos[1] * meshScale,
          mo.localPos[2] * meshScale
        );
        holder.quaternion.set(mo.localRot[0], mo.localRot[1], mo.localRot[2], mo.localRot[3]);
        holder.scale.set(
          mo.localScale[0] * meshScale,
          mo.localScale[1] * meshScale,
          mo.localScale[2] * meshScale
        );
        this.root.add(holder);

        const rec: RuntimeMeshObj = {
          data: mo,
          holder,
          age: 0,
          duration: mo.isDragon ? 1.5 : Math.min(0.65, this.maxDuration),
        };
        this.meshObjs.push(rec);

        if (mo.isDragon) {
          const rimCol = new THREE.Color(
            mo.material.addColor?.[0] ?? 0.877,
            mo.material.addColor?.[1] ?? 0.69,
            mo.material.addColor?.[2] ?? 0.327
          );
          if (overrideHex) {
            try {
              rimCol.set(overrideHex);
            } catch {
              // keep default gold
            }
          }
          // 1:1 SkillEffect/GhostShadow shader (ColorMask 0 depth pre-pass + Additive Fresnel Rim)
          // matching BLAACK_DRAGON_HAIR.mat / BLACK_DRAGON_BODY.mat / BLACK_DRAGON_CREST.mat
          const dragonDepthMat = createGhostDepthMaterial(THREE.DoubleSide, 'DragonGhostDepth');
          const dragonMat = createGhostShadowMaterial({
            name: 'DragonGhostRim',
            rimColor: rimCol,
            rimIntensity: 1.0,
            alpha: 0.95,
            side: THREE.DoubleSide,
          });
          rec.depthMat = dragonDepthMat;
          rec.mat = dragonMat;
          rec.duration = 1.45;
          if (!opts.suppressLight) {
            rec.lightSpec = {
              localPos: new THREE.Vector3(0, 1.8, 1.5),
              color: rimCol.clone(),
              intensity: 0,
              distance: 8.5 * Math.min(2, scaleMul),
            };
          }
          void loadDragonScene(mo.meshUrl)
            .then(({ root: srcRoot, animations, normScale, morphOrderByMeshName }) => {
              if (this.disposed) return;
              const clone = SkeletonUtils.clone(srcRoot);
              const morphList: Array<{ mesh: THREE.Mesh; orderedIndices: number[] }> = [];
              const dragonMeshes: THREE.Mesh[] = [];

              clone.traverse((child) => {
                const m = child as THREE.Mesh;
                if (!m.isMesh) return;
                // Keep shared geometry marked even if SkeletonUtils cloned any wrapper.
                if (m.geometry) m.geometry.userData._sharedCachedAsset = true;
                m.material = dragonMat;
                m.renderOrder = 29;
                m.frustumCulled = false;
                dragonMeshes.push(m);
                const orderedIndices = morphOrderByMeshName.get(m.name);
                if (orderedIndices && orderedIndices.length > 0 && m.morphTargetInfluences) {
                  morphList.push({ mesh: m, orderedIndices });
                }
              });

              for (const m of dragonMeshes) {
                // Skip non-skinned ghost depth duplicates for SkinnedMesh (e.g. dragonrotation)
                // since an unskinned duplicate renders a frozen bind-pose silhouette and wastes draw calls.
                if (!m.parent || (m as THREE.SkinnedMesh).isSkinnedMesh) continue;
                const depthMesh = new THREE.Mesh(m.geometry, dragonDepthMat);
                depthMesh.name = `${m.name}_GhostDepth`;
                depthMesh.position.copy(m.position);
                depthMesh.rotation.copy(m.rotation);
                depthMesh.scale.copy(m.scale);
                depthMesh.morphTargetDictionary = m.morphTargetDictionary;
                depthMesh.morphTargetInfluences = m.morphTargetInfluences;
                depthMesh.renderOrder = 28;
                depthMesh.frustumCulled = false;
                depthMesh.userData = { isJyx2GhostDepth: true };
                m.parent.add(depthMesh);
              }

              if (normScale !== 1) {
                clone.scale.multiplyScalar(normScale);
              }
              clone.position.y = 0.35;

              rec.dragonMorphs = morphList;
              holder.add(clone);
              if (animations.length > 0 && morphList.length === 0) {
                const mixer = new THREE.AnimationMixer(clone);
                const action = mixer.clipAction(animations[0]);
                action.setLoop(THREE.LoopOnce, 1);
                action.clampWhenFinished = true;
                action.play();
                rec.mixer = mixer;
              }
            })
            .catch(() => {
              // ignore missing dragon fbx
            });
        } else {
          const mat = createVfxShaderMaterial(mo.material, false, overrideHex);
          rec.mat = mat;
          void loadVfxMeshGeometry(mo.meshUrl).then((geo) => {
            if (this.disposed) return;
            const m = new THREE.Mesh(geo, mat);
            m.renderOrder = 24;
            holder.add(m);
          });
        }
      }
    }
  }

  public update(dt: number, camera?: THREE.Camera): boolean {
    if (this.disposed) return false;
    const step = dt * this.speedMult;
    this.age += step;

    const rootQuat = this.root.quaternion;
    let alive = false;

    for (const em of this.emitters) {
      if (em.update(step, camera, rootQuat)) {
        alive = true;
      }
    }

    for (const fb of this.flipbooks) {
      fb.age += step;
      if (fb.age < fb.duration) {
        alive = true;
        if (fb.batchedOffsets && fb.tileScale) {
          if (camera) {
            _fbTmpQuat.copy(rootQuat).invert().multiply(camera.quaternion);
          } else {
            _fbTmpQuat.identity();
          }
          const inst = fb.mesh as THREE.InstancedMesh;
          for (let i = 0; i < fb.batchedOffsets.length; i++) {
            const o = fb.batchedOffsets[i];
            _fbTmpPos.set(o.x, o.y + 0.25, o.z);
            _fbTmpMat.compose(_fbTmpPos, _fbTmpQuat, fb.tileScale);
            inst.setMatrixAt(i, _fbTmpMat);
          }
          inst.instanceMatrix.needsUpdate = true;
        } else if (camera) {
          fb.mesh.quaternion.copy(rootQuat).invert().multiply(camera.quaternion);
        }
        const t = Math.min(1, fb.age / fb.duration);
        const frame = Math.min(
          fb.data.frameCount - 1,
          Math.floor(fb.age * fb.data.fps)
        );
        const col = frame % fb.data.tilesX;
        const row = Math.floor(frame / fb.data.tilesX);
        const w = 1 / fb.data.tilesX;
        const h = 1 / fb.data.tilesY;
        (fb.mat.uniforms.uUvRect.value as THREE.Vector4).set(
          col * w,
          1 - (row + 1) * h,
          w,
          h
        );
        fb.mat.uniforms.uTime.value = fb.age;
        fb.mat.uniforms.uLifeT.value = t;
        const fade = (t > 0.78 ? Math.max(0, (1 - t) / 0.22) : 1) * fb.alphaAtten;
        (fb.mat.uniforms.uPartColor.value as THREE.Vector4).set(1, 1, 1, fade);
        if (fb.lightSpec) {
          fb.lightSpec.intensity = 3.8 * Math.sin(t * Math.PI);
        }
      } else {
        fb.mesh.visible = false;
        if (fb.lightSpec) fb.lightSpec.intensity = 0;
      }
    }

    for (const mo of this.meshObjs) {
      mo.age += step;
      if (mo.age < mo.duration) {
        alive = true;
        const t = Math.min(1, mo.age / mo.duration);
        if (mo.mixer) {
          mo.mixer.update(step);
        }
        if (mo.data.isDragon) {
          // 1:1 effect_long2.anim BlendShape sequence playback!
          if (mo.dragonMorphs && mo.dragonMorphs.length > 0) {
            for (const dm of mo.dragonMorphs) {
              const inf = dm.mesh.morphTargetInfluences;
              if (!inf) continue;
              inf.fill(0);
              const lastIdx = dm.orderedIndices.length - 1;
              const fPos = t * lastIdx;
              const i0 = Math.min(lastIdx, Math.floor(fPos));
              const i1 = Math.min(lastIdx, i0 + 1);
              const frac = fPos - i0;
              inf[dm.orderedIndices[i0]] = 1 - frac;
              if (i1 !== i0) inf[dm.orderedIndices[i1]] = frac;
            }
          } else {
            mo.holder.position.y = mo.data.localPos[1] + 0.55 + Math.sin(t * Math.PI) * 1.65;
            mo.holder.position.z = mo.data.localPos[2] + t * 4.2;
          }
          const fade = t < 0.08 ? t / 0.08 : t > 0.82 ? Math.max(0, (1 - t) / 0.18) : 1;
          if (mo.mat) {
            if ('uniforms' in mo.mat && (mo.mat as THREE.ShaderMaterial).uniforms.uAlpha) {
              (mo.mat as THREE.ShaderMaterial).uniforms.uAlpha.value = fade * 0.95;
            } else {
              mo.mat.opacity = fade * 0.94;
            }
          }
          if (mo.lightSpec) {
            mo.lightSpec.intensity = 4.2 * fade;
          }
        } else if (mo.mat && 'uniforms' in mo.mat) {
          const sm = mo.mat as THREE.ShaderMaterial;
          sm.uniforms.uTime.value = mo.age;
          sm.uniforms.uLifeT.value = t;
          const fade = Math.sin(t * Math.PI);
          (sm.uniforms.uPartColor.value as THREE.Vector4).set(1, 1, 1, fade);
        }
      } else {
        mo.holder.visible = false;
        if (mo.lightSpec) mo.lightSpec.intensity = 0;
      }
    }

    if (this.age >= this.maxDuration + 1.2) {
      return false;
    }
    return alive;
  }

  public collectLights(out: VfxLightRequest[]): void {
    if (this.disposed) return;
    for (const fb of this.flipbooks) {
      if (!fb.lightSpec || fb.lightSpec.intensity <= 0.02 || !fb.mesh.visible) continue;
      const wp = fb.lightSpec.localPos.clone();
      this.root.localToWorld(wp);
      out.push({
        worldPos: wp,
        color: fb.lightSpec.color,
        intensity: fb.lightSpec.intensity,
        distance: fb.lightSpec.distance,
      });
    }
    for (const mo of this.meshObjs) {
      if (!mo.lightSpec || mo.lightSpec.intensity <= 0.02 || !mo.holder.visible) continue;
      const wp = mo.lightSpec.localPos.clone();
      mo.holder.localToWorld(wp);
      out.push({
        worldPos: wp,
        color: mo.lightSpec.color,
        intensity: mo.lightSpec.intensity,
        distance: mo.lightSpec.distance,
      });
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (const em of this.emitters) em.dispose();
    for (const fb of this.flipbooks) fb.mat.dispose();
    for (const mo of this.meshObjs) {
      mo.mat?.dispose();
      mo.depthMat?.dispose();
    }
    disposeObjectSubtree(this.root);
  }
}

const MAX_ACTIVE_INSTANCES = 72;

export class Jyx2VfxRuntime {
  private readonly hostGroup: THREE.Group;
  private readonly instances: Jyx2VfxInstance[] = [];
  /** Persistent PointLight pool so VFX casts never change NUM_POINT_LIGHTS and never trigger shader recompiles. */
  private readonly pooledLights: THREE.PointLight[] = [];
  private readonly frameLightRequests: VfxLightRequest[] = [];
  private spawnGen = 0;
  public particleDensity = 1;
  /** Looping battle-wide effects (weather…): prefab id → the newest instance or 'pending'. */
  private ambient: { key: string; ids: string[]; pos: THREE.Vector3 } | null = null;
  private readonly ambientLive = new Map<string, Jyx2VfxInstance | 'pending'>();

  constructor(hostGroup: THREE.Group) {
    this.hostGroup = hostGroup;
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 8.5, 2);
      light.name = `Jyx2VfxPooledLight_${i}`;
      light.userData._vfxPooledLight = true;
      this.hostGroup.add(light);
      this.pooledLights.push(light);
    }
  }

  public get activeInstanceCount(): number {
    return this.instances.length;
  }

  private enforceInstanceCap(): void {
    while (this.instances.length >= MAX_ACTIVE_INSTANCES) {
      const ambientSet = new Set<Jyx2VfxInstance>();
      for (const v of this.ambientLive.values()) {
        if (v !== 'pending') ambientSet.add(v);
      }
      let evictIdx = this.instances.findIndex((inst) => inst.isWindingDown && !ambientSet.has(inst));
      if (evictIdx < 0) {
        evictIdx = this.instances.findIndex((inst) => !ambientSet.has(inst));
      }
      if (evictIdx < 0) break;
      const [evicted] = this.instances.splice(evictIdx, 1);
      this.hostGroup.remove(evicted.root);
      evicted.dispose();
    }
  }

  public spawn(
    prefabId: string,
    worldPos: THREE.Vector3,
    opts?: SpawnJyx2PrefabOptions
  ): boolean {
    this.spawnWith(prefabId, worldPos, opts);
    return true;
  }

  /** Spawns an in-memory prefab definition directly (for live particle editor preview, #1564). */
  public spawnPrefabDef(
    def: Jyx2VfxPrefabDef,
    worldPos: THREE.Vector3,
    opts?: SpawnJyx2PrefabOptions
  ): void {
    this.enforceInstanceCap();
    const inst = new Jyx2VfxInstance(def, worldPos, opts, this.particleDensity);
    this.hostGroup.add(inst.root);
    this.instances.push(inst);
  }

  /**
   * Batches an area layer into a single Jyx2VfxInstance when the prefab consists purely of
   * Shuriken emitters without flipbooks, meshes, or directional block rotation.
   */
  public spawnArea(
    prefabId: string,
    tilePositions: THREE.Vector3[],
    opts?: SpawnJyx2PrefabOptions
  ): boolean {
    if (tilePositions.length === 0) return false;
    if (tilePositions.length === 1) {
      return this.spawn(prefabId, tilePositions[0], opts);
    }
    const posCopies = tilePositions.map((p) => p.clone());
    const addArea = (def: Jyx2VfxPrefabDef) => {
      const canBatch =
        !def.rotateBlock &&
        !(def.meshes && def.meshes.length > 0);
      if (canBatch) {
        const center = new THREE.Vector3();
        for (const p of posCopies) center.add(p);
        center.divideScalar(posCopies.length);
        this.enforceInstanceCap();
        const inst = new Jyx2VfxInstance(
          def,
          center,
          {
            ...opts,
            tilePositions: posCopies,
            multiTileCount: opts?.multiTileCount ?? posCopies.length,
          },
          this.particleDensity
        );
        this.hostGroup.add(inst.root);
        this.instances.push(inst);
      } else {
        const hasDragon = Boolean(def.meshes?.some((m) => m.isDragon));
        let spawnTargets = posCopies;
        let dragonScaleBoost = 1;
        if (hasDragon) {
          // Cap simultaneous heavy 3D dragon meshes in large AoE casts (e.g. 潜龙功 / 金龙振翅 / 神龙鹿杖)
          // to prevent spawning 36–72 morph-target dragon instances on a single frame.
          const maxDragonTiles = this.particleDensity < 0.7 ? 2 : 4;
          if (posCopies.length > maxDragonTiles) {
            const center = new THREE.Vector3();
            for (const p of posCopies) center.add(p);
            center.divideScalar(posCopies.length);
            let centerIdx = 0;
            let bestD2 = posCopies[0].distanceToSquared(center);
            for (let i = 1; i < posCopies.length; i++) {
              const d2 = posCopies[i].distanceToSquared(center);
              if (d2 < bestD2) {
                bestD2 = d2;
                centerIdx = i;
              }
            }
            const picked: THREE.Vector3[] = [posCopies[centerIdx]];
            const step = posCopies.length / (maxDragonTiles - 1);
            for (let k = 0; k < maxDragonTiles - 1 && picked.length < maxDragonTiles; k++) {
              const idx = Math.min(posCopies.length - 1, Math.floor((k + 0.5) * step));
              if (idx !== centerIdx && !picked.includes(posCopies[idx])) {
                picked.push(posCopies[idx]);
              }
            }
            for (const p of posCopies) {
              if (picked.length >= maxDragonTiles) break;
              if (!picked.includes(p)) picked.push(p);
            }
            dragonScaleBoost = Math.min(1.28, 1 + 0.08 * Math.log2(posCopies.length / picked.length));
            spawnTargets = picked;
          }
        }
        for (let idx = 0; idx < spawnTargets.length; idx++) {
          this.enforceInstanceCap();
          const inst = new Jyx2VfxInstance(
            def,
            spawnTargets[idx],
            {
              ...opts,
              scale: (opts?.scale ?? 1) * dragonScaleBoost,
              suppressLight: idx > 0,
              multiTileCount: opts?.multiTileCount ?? posCopies.length,
            },
            this.particleDensity
          );
          this.hostGroup.add(inst.root);
          this.instances.push(inst);
        }
      }
    };
    const cached = getCachedJyx2VfxPrefab(prefabId);
    if (cached) {
      addArea(cached);
      return true;
    }
    const gen = this.spawnGen;
    void Promise.all([loadJyx2VfxCatalog(), loadModVfxCatalog()]).then(() => {
      if (gen !== this.spawnGen) return;
      const def = getCachedJyx2VfxPrefab(prefabId);
      if (!def) return;
      addArea(def);
    });
    return true;
  }

  private spawnWith(
    prefabId: string,
    worldPos: THREE.Vector3,
    opts: SpawnJyx2PrefabOptions | undefined,
    onSpawn?: (inst: Jyx2VfxInstance | null) => void
  ): void {
    const add = (def: Jyx2VfxPrefabDef) => {
      if (!onSpawn) this.enforceInstanceCap();
      const inst = new Jyx2VfxInstance(def, worldPos, opts, this.particleDensity);
      this.hostGroup.add(inst.root);
      this.instances.push(inst);
      onSpawn?.(inst);
    };
    const cached = getCachedJyx2VfxPrefab(prefabId);
    if (cached) {
      add(cached);
      return;
    }
    const gen = this.spawnGen;
    const posCopy = worldPos.clone();
    void Promise.all([loadJyx2VfxCatalog(), loadModVfxCatalog()]).then(() => {
      if (gen !== this.spawnGen) return;
      const def = getCachedJyx2VfxPrefab(prefabId);
      if (!def) {
        onSpawn?.(null);
        return;
      }
      worldPos = posCopy;
      add(def);
    });
  }

  /**
   * Keeps the given prefabs playing around `pos` until changed (a new copy starts as the old one
   * winds down). Passing the same ids again is a no-op.
   */
  public setAmbient(ids: readonly string[], pos: THREE.Vector3): void {
    const clean = ids.filter((id) => typeof id === 'string' && id);
    const key = `${clean.join('|')}@${pos.x.toFixed(2)},${pos.y.toFixed(2)},${pos.z.toFixed(2)}`;
    if (this.ambient?.key === key) return;
    this.stopAmbient();
    this.ambient = clean.length > 0 ? { key, ids: clean, pos: pos.clone() } : null;
  }

  private stopAmbient(): void {
    for (const inst of this.ambientLive.values()) {
      if (inst === 'pending') continue;
      const i = this.instances.indexOf(inst);
      if (i >= 0) {
        this.hostGroup.remove(inst.root);
        inst.dispose();
        this.instances.splice(i, 1);
      }
    }
    this.ambientLive.clear();
    this.ambient = null;
  }

  private tickAmbient(): void {
    const amb = this.ambient;
    if (!amb) return;
    for (const id of amb.ids) {
      const cur = this.ambientLive.get(id);
      if (cur === 'pending') continue;
      if (cur && !cur.isWindingDown && this.instances.includes(cur)) continue;
      this.ambientLive.set(id, 'pending');
      const key = amb.key;
      this.spawnWith(id, amb.pos, undefined, (inst) => {
        if (this.ambient?.key !== key) {
          if (inst) {
            const i = this.instances.indexOf(inst);
            if (i >= 0) this.instances.splice(i, 1);
            this.hostGroup.remove(inst.root);
            inst.dispose();
          }
          return;
        }
        // Unknown prefab: stop retrying it.
        if (!inst) amb.ids = amb.ids.filter((x) => x !== id);
        if (inst) this.ambientLive.set(id, inst);
        else this.ambientLive.delete(id);
      });
    }
  }

  public update(dt: number, camera?: THREE.Camera): void {
    this.tickAmbient();
    this.frameLightRequests.length = 0;
    for (let i = this.instances.length - 1; i >= 0; i--) {
      const inst = this.instances[i];
      if (!inst.update(dt, camera)) {
        this.hostGroup.remove(inst.root);
        inst.dispose();
        this.instances.splice(i, 1);
      } else {
        inst.collectLights(this.frameLightRequests);
      }
    }
    if (this.frameLightRequests.length > 1) {
      this.frameLightRequests.sort((a, b) => b.intensity - a.intensity);
    }
    for (let i = 0; i < this.pooledLights.length; i++) {
      const pl = this.pooledLights[i];
      const req = this.frameLightRequests[i];
      if (req) {
        pl.position.copy(req.worldPos);
        pl.color.copy(req.color);
        pl.intensity = req.intensity;
        pl.distance = req.distance;
      } else {
        pl.intensity = 0;
      }
    }
  }

  public clear(): void {
    this.spawnGen++;
    this.ambientLive.clear();
    this.ambient = null;
    for (const inst of this.instances) {
      this.hostGroup.remove(inst.root);
      inst.dispose();
    }
    this.instances.length = 0;
    for (const pl of this.pooledLights) {
      pl.intensity = 0;
    }
  }
}
