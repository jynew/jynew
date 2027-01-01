/**
 * Finds every file a remote MOD package needs, so "full" load mode can download the whole MOD
 * before it runs, and rewrites the package to point at the local copies.
 *
 * What counts as a MOD file:
 * - any string value that is a MOD-relative `assets/...` path (resolved against the asset base URL);
 * - values of known URL fields (`gltfUrl`, `sceneMetaUrl`, ...) that are relative or absolute http(s);
 * - any absolute http(s) URL whose path ends in a known asset extension;
 * - extra paths listed in the catalog entry's `assetFiles` (for paths built by scripts at runtime).
 *
 * Root-relative paths (`/assets/jyx2/...`) are the game's own bundled resources and are left alone.
 */

/** Fields that always hold a URL to a MOD file. */
export const MOD_URL_FIELD_KEYS: ReadonlySet<string> = new Set([
  'gltfUrl',
  'sceneGltfUrl',
  'sceneMetaUrl',
  'battleSceneGltfUrl',
  'battleSceneMetaUrl',
  'titleBgUrl',
  'titleLogoUrl',
  'coverUrl',
  'logoUrl',
  'posterUrl',
  'loadingImages',
  'sceneLoadingImages',
  'battleLoadingImages',
  'loadingImageUrl',
  'iconUrl',
  'uiFontUrl',
  'videoUrl',
  'movieUrl',
  'bgmUrl',
  'audioUrl',
  'soundUrl',
]);

const ASSET_EXTENSION_RE =
  /\.(png|jpe?g|webp|gif|svg|avif|bmp|glb|gltf|bin|fbx|obj|mtl|tga|ktx2|dds|hdr|mp3|ogg|oga|wav|m4a|aac|flac|webm|mp4|woff2?|ttf|otf)$/i;

/** Local folder for files that were not under the MOD's own `assets/` tree. */
export const REMOTE_ASSET_DIR = 'assets/_remote';

export interface PlannedModAsset {
  /** Absolute URL to download. */
  url: string;
  /** Path the file is stored under and the package refers to after localization (`assets/...`). */
  localPath: string;
  /** Best-effort probe (e.g. script literals or optional catalogs): 404/410 is not recorded as missing. */
  optional?: boolean;
}

export interface ModAssetPlan {
  assets: PlannedModAsset[];
  /** Returns a deep copy of the package with every planned reference replaced by its local path. */
  localize<T>(pkg: T): T;
}

/** Normalizes a MOD-relative `assets/...` path, or returns null when the value is not one. */
export function normalizeModAssetPath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^(https?:|blob:|data:|\/)/i.test(trimmed)) return null;
  const norm = trimmed.replace(/\\/g, '/').replace(/^\.\//, '').split(/[?#]/)[0];
  if (!norm.startsWith('assets/')) return null;
  const segments = norm.split('/');
  if (segments.some((s) => s === '..' || s === '.' || s === '')) return null;
  if (/[*<>|"]|\$\{/.test(norm)) return null;
  return norm;
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function safeBaseName(url: URL): string {
  const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || 'file');
  const cleaned = last.replace(/[^\w.\-À-￿]/g, '_').slice(-80);
  return cleaned || 'file';
}

function tryUrl(raw: string, base?: string): URL | null {
  try {
    return base ? new URL(raw, base) : new URL(raw);
  } catch {
    return null;
  }
}

/** Local path for a file outside the MOD's `assets/` tree: stable per URL. */
export function remoteAssetLocalPath(absoluteUrl: string): string {
  const u = tryUrl(absoluteUrl);
  const name = u ? safeBaseName(u) : 'file';
  return `${REMOTE_ASSET_DIR}/${fnv1a(absoluteUrl)}/${name}`;
}

/**
 * @param pkg      raw package JSON as published (not passed through `rewriteModAssetUrls`)
 * @param baseUrl  absolute URL that MOD-relative paths resolve against
 * @param extraPaths optional `assets/...` paths to prefetch (catalog `assetFiles`)
 */
export function planModAssets(
  pkg: unknown,
  baseUrl: string,
  extraPaths: readonly string[] = []
): ModAssetPlan {
  const byRef = new Map<string, PlannedModAsset>();
  const byLocal = new Map<string, PlannedModAsset>();

  const plan = (value: string, key: string | null): PlannedModAsset | null => {
    const cached = byRef.get(value);
    if (cached) return cached;
    const trimmed = value.trim();
    if (!trimmed || /^(data:|blob:)/i.test(trimmed)) return null;

    let planned: PlannedModAsset | null = null;
    const assetPath = normalizeModAssetPath(trimmed);
    if (assetPath) {
      const u = tryUrl(assetPath, baseUrl);
      if (u) planned = { url: u.href, localPath: assetPath };
    } else if (/^https?:/i.test(trimmed)) {
      const u = tryUrl(trimmed);
      if (u && (key !== null && MOD_URL_FIELD_KEYS.has(key) || ASSET_EXTENSION_RE.test(u.pathname))) {
        planned = { url: u.href, localPath: remoteAssetLocalPath(u.href) };
      }
    } else if (key !== null && MOD_URL_FIELD_KEYS.has(key) && !trimmed.startsWith('/')) {
      const u = tryUrl(trimmed, baseUrl);
      if (u && /^https?:$/.test(u.protocol)) {
        planned = { url: u.href, localPath: remoteAssetLocalPath(u.href) };
      }
    }
    if (!planned) return null;
    const existing = byLocal.get(planned.localPath);
    if (existing) planned = existing;
    else byLocal.set(planned.localPath, planned);
    byRef.set(value, planned);
    return planned;
  };

  const walk = (node: unknown, key: string | null): void => {
    if (typeof node === 'string') {
      plan(node, key);
    } else if (Array.isArray(node)) {
      for (const item of node) walk(item, key);
    } else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, k);
    }
  };
  walk(pkg, null);
  // Also discover string-literal `assets/...` references embedded inside MOD scripts (optional probes).
  const SCRIPT_ASSET_RE = /(['"`])(assets\/[^'"`\s*?<>|$\\]+\.[a-z0-9]{1,8})\1/gi;
  const scanScriptNode = (node: unknown) => {
    if (typeof node === 'string') {
      SCRIPT_ASSET_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = SCRIPT_ASSET_RE.exec(node))) {
        const assetPath = normalizeModAssetPath(m[2]);
        if (!assetPath || byLocal.has(assetPath)) continue;
        const u = tryUrl(assetPath, baseUrl);
        if (!u) continue;
        byLocal.set(assetPath, { url: u.href, localPath: assetPath, optional: true });
      }
    } else if (Array.isArray(node)) {
      for (const item of node) scanScriptNode(item);
    } else if (node && typeof node === 'object') {
      for (const v of Object.values(node as Record<string, unknown>)) scanScriptNode(v);
    }
  };
  if (pkg && typeof pkg === 'object') {
    const p = pkg as Record<string, unknown>;
    if (p.scripts) scanScriptNode(p.scripts);
    if (p.luaScripts) scanScriptNode(p.luaScripts);
  }
  for (const p of extraPaths) plan(p, null);

  const localizeNode = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const hit = byRef.get(node);
      return hit ? hit.localPath : node;
    }
    if (Array.isArray(node)) return node.map(localizeNode);
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) out[k] = localizeNode(v);
      return out;
    }
    return node;
  };

  return {
    assets: [...byLocal.values()],
    localize: <T,>(p: T) => localizeNode(p) as T,
  };
}

/**
 * External files a `.gltf` JSON needs (buffers and images given by relative URI), as local paths
 * next to the `.gltf` file and the URLs to fetch them from.
 */
export function planGltfDependencies(
  gltfText: string,
  gltfUrl: string,
  gltfLocalPath: string
): PlannedModAsset[] {
  let json: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  try {
    json = JSON.parse(gltfText);
  } catch {
    return [];
  }
  const dir = gltfLocalPath.includes('/') ? gltfLocalPath.slice(0, gltfLocalPath.lastIndexOf('/') + 1) : '';
  const out: PlannedModAsset[] = [];
  for (const ref of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    const uri = ref?.uri;
    if (!uri || /^(data:|blob:)/i.test(uri)) continue;
    const u = tryUrl(uri, gltfUrl);
    if (!u) continue;
    if (/^[a-z]+:/i.test(uri)) {
      out.push({ url: u.href, localPath: remoteAssetLocalPath(u.href) });
      continue;
    }
    const local = normalizeModAssetPath(`${dir}${decodeURIComponent(uri)}`);
    if (local) out.push({ url: u.href, localPath: local });
  }
  return out;
}

function deriveModBaseUrl(baseUrl: string, baseLocalPath: string, explicitModBaseUrl?: string): string {
  if (explicitModBaseUrl) return explicitModBaseUrl.endsWith('/') ? explicitModBaseUrl : `${explicitModBaseUrl}/`;
  const u = tryUrl(baseUrl);
  const normLocal = baseLocalPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (u && normLocal) {
    const decodedPath = decodeURIComponent(u.pathname);
    if (decodedPath.toLowerCase().endsWith(`/${normLocal.toLowerCase()}`)) {
      u.pathname = decodedPath.slice(0, decodedPath.length - normLocal.length);
      u.search = '';
      u.hash = '';
      return u.href;
    }
  }
  return urlDirectory(baseUrl);
}

/**
 * Resolves a reference found inside a MOD file (`meta.json`, `vfx-catalog.json`, etc.):
 * - MOD-root-relative `assets/...` resolves against `modBaseUrl` (never double-prefixing `assets/scenes/assets/scenes/...`);
 * - true relative paths (`./`, `../`, `foo.png`) resolve against `fileUrl`.
 */
function resolvePlannedAssetUrl(
  ref: string,
  fileUrl: string,
  fileLocalPath: string,
  explicitModBaseUrl?: string
): URL | null {
  if (normalizeModAssetPath(ref)) {
    const rootBase = deriveModBaseUrl(fileUrl, fileLocalPath, explicitModBaseUrl);
    return tryUrl(ref.replace(/^\.\//, ''), rootBase);
  }
  return tryUrl(ref, fileUrl);
}

function resolveRelativeModAssetPath(baseLocalPath: string, relUri: string): string | null {
  const cleanRel = decodeURIComponent(relUri.split(/[?#]/)[0]).replace(/\\/g, '/');
  const normDirect = normalizeModAssetPath(cleanRel);
  if (normDirect) return normDirect;
  const baseParts = baseLocalPath.replace(/\\/g, '/').split('/').slice(0, -1);
  for (const seg of cleanRel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (baseParts.length === 0) return null;
      baseParts.pop();
    } else {
      baseParts.push(seg);
    }
  }
  return normalizeModAssetPath(baseParts.join('/'));
}

/**
 * External assets referenced by a `.meta.json` scene metadata file (`terrainSplat` control maps,
 * tile layers, and 6-face `skybox` cubemaps).
 */
export function planSceneMetaDependencies(
  metaText: string,
  metaUrl: string,
  metaLocalPath: string,
  modBaseUrl?: string
): PlannedModAsset[] {
  let json: {
    terrainSplat?: { splatUrls?: string[]; layers?: Array<{ url?: string }> };
    skybox?: { baseUrl?: string };
  };
  try {
    json = JSON.parse(metaText);
  } catch {
    return [];
  }
  const refs: string[] = [];
  for (const s of json.terrainSplat?.splatUrls ?? []) {
    if (typeof s === 'string' && s.trim()) refs.push(s.trim());
  }
  for (const layer of json.terrainSplat?.layers ?? []) {
    if (typeof layer?.url === 'string' && layer.url.trim()) refs.push(layer.url.trim());
  }
  if (typeof json.skybox?.baseUrl === 'string' && json.skybox.baseUrl.trim()) {
    const base = json.skybox.baseUrl.trim().replace(/\/+$/, '');
    for (const face of ['px.jpg', 'nx.jpg', 'py.jpg', 'ny.jpg', 'pz.jpg', 'nz.jpg']) {
      refs.push(`${base}/${face}`);
    }
  }
  const out: PlannedModAsset[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (/^(data:|blob:|\/)/i.test(ref)) continue;
    const local = resolveRelativeModAssetPath(metaLocalPath, ref);
    if (!local || seen.has(local)) continue;
    const u = resolvePlannedAssetUrl(ref, metaUrl, metaLocalPath, modBaseUrl);
    if (!u) continue;
    seen.add(local);
    out.push({ url: u.href, localPath: local });
  }
  return out;
}

/**
 * External buffers/images referenced by a binary `.glb` JSON chunk (e.g. shared `../shared/tex/*.webp`),
 * plus optional companion `.terrain-v1.bin` sidecar heightmap for scene GLBs.
 */
export function planGlbDependencies(
  glbBytes: Uint8Array,
  glbUrl: string,
  glbLocalPath: string
): PlannedModAsset[] {
  const out: PlannedModAsset[] = [];
  const seen = new Set<string>();
  const addRef = (uri: string) => {
    if (!uri || /^(data:|blob:|\/)/i.test(uri)) return;
    const u = tryUrl(uri, glbUrl);
    if (!u) return;
    const local = /^[a-z]+:/i.test(uri)
      ? remoteAssetLocalPath(u.href)
      : resolveRelativeModAssetPath(glbLocalPath, uri);
    if (!local || seen.has(local)) return;
    seen.add(local);
    out.push({ url: u.href, localPath: local });
  };

  if (glbBytes.byteLength >= 20) {
    const dv = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength);
    const magic = dv.getUint32(0, true);
    const chunkLen = dv.getUint32(12, true);
    const chunkType = dv.getUint32(16, true);
    if (magic === 0x46546c67 && chunkType === 0x4e4f534a && 20 + chunkLen <= glbBytes.byteLength) {
      try {
        const jsonText = new TextDecoder().decode(glbBytes.subarray(20, 20 + chunkLen));
        const json = JSON.parse(jsonText) as {
          buffers?: Array<{ uri?: string }>;
          images?: Array<{ uri?: string }>;
        };
        for (const ref of [...(json.buffers ?? []), ...(json.images ?? [])]) {
          if (typeof ref?.uri === 'string') addRef(ref.uri);
        }
      } catch {
        // ignore malformed JSON chunk
      }
    }
  }

  // Optional world-terrain binary height sidecar next to scene `.glb` files (404-tolerant in installer)
  if (/\.glb$/i.test(glbLocalPath) && glbLocalPath.includes('/scenes/')) {
    const binLocal = glbLocalPath.replace(/\.glb$/i, '.terrain-v1.bin');
    const binUrl = glbUrl.replace(/\.glb(?=[?#]|$)/i, '.terrain-v1.bin');
    if (binLocal !== glbLocalPath && !seen.has(binLocal)) {
      seen.add(binLocal);
      out.push({ url: binUrl, localPath: binLocal });
    }
  }

  return out;
}

/**
 * External assets referenced by a `assets/vfx/vfx-catalog.json` or `assets/weapons/weapon-catalog.json`
 * catalog file (textures, meshes, icons, gltf models).
 */
function planCatalogUrlDependencies(
  catalogText: string,
  catalogUrl: string,
  catalogLocalPath: string,
  urlKeys: ReadonlySet<string>,
  modBaseUrl?: string
): PlannedModAsset[] {
  let json: unknown;
  try {
    json = JSON.parse(catalogText);
  } catch {
    return [];
  }
  const out: PlannedModAsset[] = [];
  const seen = new Set<string>();
  const addRef = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || /^(data:|blob:|\/|builtin:)/i.test(trimmed)) return;
    const u = resolvePlannedAssetUrl(trimmed, catalogUrl, catalogLocalPath, modBaseUrl);
    if (!u || !/^https?:$/.test(u.protocol)) return;
    const local = /^[a-z]+:/i.test(trimmed)
      ? remoteAssetLocalPath(u.href)
      : resolveRelativeModAssetPath(catalogLocalPath, trimmed);
    if (!local || seen.has(local)) return;
    seen.add(local);
    out.push({ url: u.href, localPath: local });
  };
  const walk = (node: unknown, key: string | null) => {
    if (typeof node === 'string') {
      if (key !== null && urlKeys.has(key)) addRef(node);
      else if (normalizeModAssetPath(node)) addRef(node);
    } else if (Array.isArray(node)) {
      for (const item of node) walk(item, key);
    } else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, k);
    }
  };
  walk(json, null);
  return out;
}

const VFX_CATALOG_URL_KEYS: ReadonlySet<string> = new Set([
  'mainTexUrl',
  'noiseTexUrl',
  'maskTexUrl',
  'emissionTexUrl',
  'meshUrl',
]);

const WEAPON_CATALOG_URL_KEYS: ReadonlySet<string> = new Set([
  'gltfUrl',
  'iconUrl',
  'meshUrl',
]);

export function planVfxCatalogDependencies(
  catalogText: string,
  catalogUrl: string,
  catalogLocalPath: string,
  modBaseUrl?: string
): PlannedModAsset[] {
  return planCatalogUrlDependencies(catalogText, catalogUrl, catalogLocalPath, VFX_CATALOG_URL_KEYS, modBaseUrl);
}

export function planWeaponCatalogDependencies(
  catalogText: string,
  catalogUrl: string,
  catalogLocalPath: string,
  modBaseUrl?: string
): PlannedModAsset[] {
  return planCatalogUrlDependencies(catalogText, catalogUrl, catalogLocalPath, WEAPON_CATALOG_URL_KEYS, modBaseUrl);
}

/** Rewrites the relative URIs of a `.gltf` JSON through `mapUri` (used to point them at blob URLs). */
export function rewriteGltfUris(gltfText: string, mapUri: (uri: string) => string | undefined): string {
  let json: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  try {
    json = JSON.parse(gltfText);
  } catch {
    return gltfText;
  }
  for (const ref of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    if (!ref?.uri || /^(data:|blob:)/i.test(ref.uri)) continue;
    const next = mapUri(ref.uri);
    if (next) ref.uri = next;
  }
  return JSON.stringify(json);
}

/** Directory part of an absolute URL (with trailing slash). */
export function urlDirectory(absoluteUrl: string): string {
  const u = tryUrl(absoluteUrl);
  if (!u) return absoluteUrl;
  u.search = '';
  u.hash = '';
  u.pathname = u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
  return u.href;
}
