import * as THREE from 'three';

export interface IndexedGlbNodes {
  nodeByPath: Map<string, THREE.Object3D>;
  nodesByPath: Map<string, THREE.Object3D[]>;
}

/**
 * Indexes every node in a GLB hierarchy by both unique sibling-disambiguated paths
 * (`Foo/Bar#2`) for 1:1 editor picking/instantiation AND raw paths (`Foo/Bar`) for legacy lookups.
 */
export function indexGlbNodePaths(glbRoot: THREE.Object3D): IndexedGlbNodes {
  const nodeByPath = new Map<string, THREE.Object3D>();
  const nodesByPath = new Map<string, THREE.Object3D[]>();

  const registerRaw = (rawPath: string, obj: THREE.Object3D) => {
    const list = nodesByPath.get(rawPath);
    if (list) list.push(obj);
    else nodesByPath.set(rawPath, [obj]);
  };

  const walk = (
    parent: THREE.Object3D,
    uniquePrefix: string,
    rawPrefix: string,
    origPrefix: string
  ) => {
    const counts = new Map<string, number>();
    for (const child of parent.children) {
      const baseName = child.name || child.type || 'Node';
      const origName =
        (typeof child.userData?._jyx3OrigName === 'string' && child.userData._jyx3OrigName) ||
        baseName;
      const nextCount = (counts.get(baseName) ?? 0) + 1;
      counts.set(baseName, nextCount);
      const uniqueSeg = nextCount === 1 ? baseName : `${baseName}#${nextCount}`;
      const uniquePath = uniquePrefix ? `${uniquePrefix}/${uniqueSeg}` : uniqueSeg;
      const rawPath = rawPrefix ? `${rawPrefix}/${baseName}` : baseName;
      const origPath = origPrefix ? `${origPrefix}/${origName}` : origName;

      child.userData._jyx3NodePath = uniquePath;
      child.userData._jyx3RawPath = rawPath;
      if (origPath !== rawPath) {
        child.userData._jyx3OrigPath = origPath;
      }

      nodeByPath.set(uniquePath, child);
      registerRaw(uniquePath, child);
      if (rawPath !== uniquePath) {
        registerRaw(rawPath, child);
      }
      if (origPath !== uniquePath && origPath !== rawPath) {
        registerRaw(origPath, child);
      }

      if (child.children.length > 0) {
        walk(child, uniquePath, rawPath, origPath);
      }
    }
  };

  walk(glbRoot, '', '', '');
  return { nodeByPath, nodesByPath };
}

export function sanitizeGlbPath(rawPath: string): string {
  return rawPath
    .split('/')
    .map((seg) => {
      const m = seg.match(/^(.*?)(#\d+)$/);
      if (m) {
        return `${THREE.PropertyBinding.sanitizeNodeName(m[1])}${m[2]}`;
      }
      return THREE.PropertyBinding.sanitizeNodeName(seg);
    })
    .join('/');
}

export function resolveIndexedGlbNode(
  indexed: IndexedGlbNodes,
  queryPath: string
): THREE.Object3D | null {
  const cleanQuery = normalizeSlashes(queryPath);
  if (!cleanQuery) return null;

  const tryDirect = (p: string): THREE.Object3D | null =>
    indexed.nodeByPath.get(p) ?? indexed.nodesByPath.get(p)?.[0] ?? null;

  const exact = tryDirect(cleanQuery);
  if (exact) return exact;

  const sanitized = sanitizeGlbPath(cleanQuery);
  if (sanitized !== cleanQuery) {
    const sanHit = tryDirect(sanitized);
    if (sanHit) return sanHit;
  }

  const stripped = cleanQuery.replace(/#\d+(?=\/|$)/g, '');
  if (stripped !== cleanQuery) {
    const strippedHit = tryDirect(stripped);
    if (strippedHit) return strippedHit;
  }

  const sanStripped = sanitizeGlbPath(stripped);
  if (sanStripped !== sanitized && sanStripped !== stripped) {
    const sanStrippedHit = tryDirect(sanStripped);
    if (sanStrippedHit) return sanStrippedHit;
  }

  for (const [actualPath, obj] of indexed.nodeByPath.entries()) {
    if (matchesGlbPath(actualPath, cleanQuery, false)) return obj;
  }
  for (const [actualPath, obj] of indexed.nodeByPath.entries()) {
    if (matchesGlbPath(actualPath, cleanQuery, true)) return obj;
  }
  if (stripped !== cleanQuery) {
    for (const [actualPath, obj] of indexed.nodeByPath.entries()) {
      if (matchesGlbPath(actualPath, stripped, false)) return obj;
    }
    for (const [actualPath, obj] of indexed.nodeByPath.entries()) {
      if (matchesGlbPath(actualPath, stripped, true)) return obj;
    }
  }
  return null;
}

function normalizeSlashes(p: string): string {
  return p.replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
}

export function matchesGlbPath(actualPath: string, queryPath: string, allowNumericSuffix = true): boolean {
  const cleanActual = normalizeSlashes(actualPath);
  const cleanQuery = normalizeSlashes(queryPath);
  if (!cleanQuery) return false;
  if (cleanActual === cleanQuery) return true;
  const actSegs = cleanActual.split('/');
  const qSegs = cleanQuery.split('/');
  if (actSegs.length !== qSegs.length) return false;
  for (let i = 0; i < qSegs.length; i++) {
    // Some exported scene metadata contains Unity names as a quoted string with
    // the unicode escapes still present (for example `"\\u9752..."`). GLTF
    // node names contain the decoded name, so normalize the metadata segment
    // before comparing. This also keeps nav obstacles in sync with event paths.
    const qRaw = decodeUnityPathSegment(qSegs[i]);
    const actRaw = decodeUnityPathSegment(actSegs[i]);
    const qHasIndex = /#\d+$/.test(qRaw);
    const actSeg = qHasIndex ? actRaw : actRaw.replace(/#\d+$/, '');
    const q = THREE.PropertyBinding.sanitizeNodeName(qRaw);
    if (actSeg === q || actSeg === qRaw) continue;
    if (allowNumericSuffix && actSeg.startsWith(`${q}_`) && /^\d+$/.test(actSeg.slice(q.length + 1))) continue;
    return false;
  }
  return true;
}

function decodeUnityPathSegment(raw: string): string {
  const unquoted = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')
    ? raw.slice(1, -1)
    : raw;
  return unquoted.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16))
  );
}

/**
 * Indexes actual GLB paths by their (decoded) last segment so `matchesGlbPath` lookups only test
 * plausible candidates. Same results as scanning every path, but O(candidates) per query instead of
 * O(paths) — scenes with ~2000 dynamic markers × ~3000 nodes spent seconds in the full scan.
 */
export function createGlbPathMatcher(actualPaths: Iterable<string>, includeSuffixedSiblings = false): (queryPath: string) => string[] {
  const byLast = new Map<string, string[]>();
  const order = new Map<string, number>();
  const add = (key: string, path: string) => {
    const list = byLast.get(key);
    if (!list) byLast.set(key, [path]);
    else if (list[list.length - 1] !== path) list.push(path);
  };
  for (const path of actualPaths) {
    order.set(path, order.size);
    const clean = normalizeSlashes(path);
    const last = decodeUnityPathSegment(clean.slice(clean.lastIndexOf('/') + 1));
    const noIndex = last.replace(/#\d+$/, '');
    for (const k of new Set([last, noIndex, last.replace(/_\d+$/, ''), noIndex.replace(/_\d+$/, '')])) add(k, path);
  }
  return (queryPath: string) => {
    const cleanQuery = normalizeSlashes(queryPath);
    if (!cleanQuery) return [];
    const qRaw = decodeUnityPathSegment(cleanQuery.slice(cleanQuery.lastIndexOf('/') + 1));
    const keys = new Set([qRaw, THREE.PropertyBinding.sanitizeNodeName(qRaw)]);
    const exact: string[] = [];
    const fuzzy: string[] = [];
    const seen = new Set<string>();
    for (const k of keys) {
      for (const path of byLast.get(k) ?? []) {
        if (seen.has(path)) continue;
        seen.add(path);
        if (matchesGlbPath(path, cleanQuery, false)) exact.push(path);
        else if (matchesGlbPath(path, cleanQuery, true)) fuzzy.push(path);
      }
    }
    // Prefer exact matches so an independent `foo_1` node is never pulled in alongside `foo`.
    const out = includeSuffixedSiblings ? exact.concat(fuzzy) : exact.length > 0 ? exact : fuzzy;
    // Keep the caller's iteration order (first match wins in some callers).
    return out.sort((a, b) => order.get(a)! - order.get(b)!);
  };
}
