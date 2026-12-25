import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ModPackage } from '../src/core/schema/modSchema';
import {
  ALL_BUILTIN_MOD_KEYS,
  BUILTIN_MOD_DESCRIPTORS,
  DEFAULT_BUILD_MOD_KEYS,
  type BuiltinModKey,
} from '../src/core/store/builtinModsMeta';
import {
  buildEntryFromModPackage,
  resolveRelativeUrl,
  type ModCatalogEntry,
  type ModSourceCatalog,
} from '../src/core/store/modSourceSchema';

export interface BuildCatalogOptions {
  publicDir: string;
  selectedKeys?: readonly BuiltinModKey[];
  sourceId?: string;
  sourceName?: string;
  sourceDesc?: string;
  baseUrl?: string;
}

/**
 * Discovers which built-in MOD keys have runnable packages available under `publicDir/mods`.
 */
export function detectAvailableBuiltinKeys(publicDir: string): BuiltinModKey[] {
  const out: BuiltinModKey[] = [];
  for (const key of ALL_BUILTIN_MOD_KEYS) {
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    if (desc.jsonFile) {
      const diskPath = path.join(publicDir, 'mods', desc.jsonFile);
      if (fs.existsSync(diskPath)) {
        out.push(key);
      }
    }
  }
  return out;
}

/**
 * Generates a standardized `ModSourceCatalog` JSON manifest from selected built-in MODs.
 */
export function buildModCatalog(opts: BuildCatalogOptions): ModSourceCatalog {
  const selected = opts.selectedKeys?.length ? opts.selectedKeys : DEFAULT_BUILD_MOD_KEYS;
  const entries: ModCatalogEntry[] = [];
  const baseUrl = opts.baseUrl?.trim() || undefined;

  for (const key of selected) {
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    if (!desc || !desc.jsonFile) continue;

    const jsonPath = path.join(opts.publicDir, 'mods', desc.jsonFile);
    if (!fs.existsSync(jsonPath)) continue;

    const stat = fs.statSync(jsonPath);
    const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as ModPackage;
    entries.push(
      buildEntryFromModPackage(raw, {
        id: desc.id,
        slug: desc.slug,
        name: desc.name,
        subtitle: desc.subtitle,
        description: desc.description,
        author: desc.author,
        version: desc.version,
        category: desc.category,
        tags: desc.tags,
        packageUrl: resolveRelativeUrl(`/mods/${desc.jsonFile}`, baseUrl),
        coverUrl: resolveRelativeUrl(desc.coverUrl ?? raw.jyx2Meta?.titleBgUrl, baseUrl),
        logoUrl: resolveRelativeUrl(
          desc.logoUrl ?? (desc.coverUrl ? undefined : raw.jyx2Meta?.titleLogoUrl),
          baseUrl
        ),
        loadingImages: raw.meta.loadingImages?.length
          ? raw.meta.loadingImages
              .map((img) => resolveRelativeUrl(img, baseUrl))
              .filter((img): img is string => Boolean(img))
          : undefined,
        loadingTips: raw.meta.loadingTips?.length ? [...raw.meta.loadingTips] : undefined,
        assetBaseUrl: baseUrl,
        packageSizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
        featured: desc.featured,
      })
    );
  }

  return {
    schemaVersion: '1.0.0',
    sourceId: opts.sourceId ?? 'jyx3-builtin',
    sourceName: opts.sourceName ?? '官方内置数据源',
    description:
      opts.sourceDesc ??
      `随包内置 ${entries.map((e) => e.name).join(' / ') || '示例 MOD'}`,
    updatedAt: new Date().toISOString(),
    mods: entries,
  };
}

export interface PruneDistResult {
  removedFiles: number;
  removedDirs: number;
  keptMods: BuiltinModKey[];
}

/**
 * What a build without some built-in MODs leaves out of `dist/`, as paths relative to `dist/`.
 * `dir-except-prefix` drops the directory's entries except names matching one of the `keep` prefixes.
 * Shared by real pruning and by the per-MOD asset manifests, so both always agree.
 */
export type PruneRule =
  | { kind: 'file'; rel: string }
  | { kind: 'dir'; rel: string }
  | { kind: 'dir-except-prefix'; rel: string; keep: readonly string[] };

export function pruneRulesFor(
  selectedKeys: readonly BuiltinModKey[],
  opts?: { keepAllAssets?: boolean }
): PruneRule[] {
  const kept = new Set<BuiltinModKey>(selectedKeys);
  const rules: PruneRule[] = [];

  // 1. Unselected MOD package JSONs
  for (const key of ALL_BUILTIN_MOD_KEYS) {
    if (kept.has(key)) continue;
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    if (desc.jsonFile) rules.push({ kind: 'file', rel: `mods/${desc.jsonFile}` });
    rules.push({ kind: 'file', rel: `mods/${key}.assets.json` });
  }

  if (opts?.keepAllAssets) {
    return rules;
  }

  if (!kept.has('autochess')) {
    rules.push({ kind: 'file', rel: 'assets/mods/autochess-banner.webp' });
  }

  // 2. Auto Chess shares two maps (GLB + metadata + splats) and two props from other GLBs.
  if (!kept.has('sample')) {
    rules.push(
      kept.has('autochess')
        ? { kind: 'dir-except-prefix', rel: 'assets/jyx2-3d/scenes/sample',
            keep: ['00_mochuanlinju.', '00_Battle.', '02_wanzhushuyuan.glb', '19_wujifang.glb'] }
        : { kind: 'dir', rel: 'assets/jyx2-3d/scenes/sample' },
      { kind: 'dir', rel: 'assets/jyx2/sample-head' },
      { kind: 'dir', rel: 'assets/jyx2/sample-musics' },
      { kind: 'file', rel: 'assets/jyx2/ui/sample-banner.png' }
    );
  }

  // 3. Roguelike-exclusive scenes, portraits, musics & cover banners
  if (!kept.has('roguelike')) {
    rules.push(
      { kind: 'dir', rel: 'assets/jyx2-3d/scenes/xiastart_roguelike' },
      { kind: 'dir', rel: 'assets/jyx2/roguelike-head' },
      { kind: 'dir', rel: 'assets/jyx2/roguelike-musics' },
      { kind: 'file', rel: 'assets/jyx2/ui/roguelike-bg.png' },
      { kind: 'file', rel: 'assets/jyx2/ui/roguelike-banner.png' }
    );
  }

  // 4. JYX2 scenes: drop everything if neither jyx2 nor roguelike is selected;
  //    with only roguelike, keep the `Jyx2Battle_*` battle arenas it fights in.
  if (!kept.has('jyx2')) {
    rules.push(
      { kind: 'file', rel: 'assets/jyx2/ui/jyx2-bg.png' },
      { kind: 'file', rel: 'assets/jyx2/ui/jyx2-banner.png' },
      { kind: 'file', rel: 'assets/jyx2/ui/jyx2-logo.png' },
      kept.has('roguelike')
        ? { kind: 'dir-except-prefix', rel: 'assets/jyx2-3d/scenes/jyx2', keep: ['Jyx2Battle_'] }
        : { kind: 'dir', rel: 'assets/jyx2-3d/scenes/jyx2' }
    );
  }
  return rules;
}

/** Whether a `dist/`-relative file path (forward slashes) is removed by any of the rules. */
export function isPrunedPath(rel: string, rules: readonly PruneRule[]): boolean {
  for (const r of rules) {
    if (r.kind === 'file' && rel === r.rel) return true;
    if (r.kind === 'dir' && (rel === r.rel || rel.startsWith(`${r.rel}/`))) return true;
    if (r.kind === 'dir-except-prefix' && rel.startsWith(`${r.rel}/`)) {
      const first = rel.slice(r.rel.length + 1).split('/')[0];
      if (!r.keep.some((prefix) => first.startsWith(prefix))) return true;
    }
  }
  return false;
}

function removeFileIfExists(p: string): number {
  if (!fs.existsSync(p)) return 0;
  fs.rmSync(p, { force: true });
  return 1;
}

function removeDirIfExists(p: string): number {
  if (!fs.existsSync(p)) return 0;
  fs.rmSync(p, { recursive: true, force: true });
  return 1;
}

/**
 * Prunes unselected MOD JSON packages and heavy MOD-specific 3D/portrait bundles from `dist/`.
 * Preserves shared UI chrome, fonts, SFX, musics, character GLBs, and Battle arenas needed by `roguelike`.
 */
export function pruneDistForSelectedMods(
  distDir: string,
  selectedKeys: readonly BuiltinModKey[],
  opts?: { keepAllAssets?: boolean }
): PruneDistResult {
  let removedFiles = 0;
  let removedDirs = 0;
  for (const rule of pruneRulesFor(selectedKeys, opts)) {
    const target = path.join(distDir, ...rule.rel.split('/'));
    if (rule.kind === 'file') {
      removedFiles += removeFileIfExists(target);
    } else if (rule.kind === 'dir') {
      removedDirs += removeDirIfExists(target);
    } else if (fs.existsSync(target)) {
      for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        if (rule.keep.some((prefix) => entry.name.startsWith(prefix))) continue;
        const child = path.join(target, entry.name);
        if (entry.isDirectory()) removedDirs += removeDirIfExists(child);
        else removedFiles += removeFileIfExists(child);
      }
    }
  }
  return {
    removedFiles,
    removedDirs,
    keptMods: [...new Set<BuiltinModKey>(selectedKeys)],
  };
}

/**
 * Per-MOD asset manifests for the web build's "full download" mode, written to
 * `dist/mods/<key>.assets.json` (and `core.assets.json` for files every MOD shares).
 *
 * A MOD's manifest lists every file a build containing only that MOD would ship (same rules as
 * `pruneRulesFor`), page and code included, so the MOD runs with no network at all. `core` is a
 * build with no built-in MOD: the page and shared engine assets that remote MODs rely on.
 * Files shared by several manifests are stored once by the client.
 *
 * Run on the final `dist/` (after compression), since that step renames and rewrites files.
 */
export const MOD_ASSET_MANIFEST_SCHEMA = 1;
export const CORE_ASSET_MANIFEST_KEY = 'core';

export interface ModAssetManifestFile {
  schema: number;
  key: string;
  buildId: string;
  totalBytes: number;
  /** `[dist-relative path, size in bytes, content hash]` */
  files: Array<[string, number, string]>;
}

/**
 * Files an offline copy needs: the page and its code, MOD packages, catalog and every asset.
 * Left out: the manifests themselves and GitHub Pages helpers (`404.html` is a copy of index.html).
 */
export function isOfflineCopyPath(rel: string): boolean {
  if (rel.endsWith('.assets.json')) return false;
  return rel !== '404.html' && rel !== '.nojekyll';
}

function listFilesRecursive(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) walk(path.join(dir, ent.name), rel);
      else if (ent.isFile()) out.push(rel);
    }
  };
  if (fs.existsSync(root)) walk(root, '');
  return out;
}

export function writeModAssetManifests(
  distDir: string,
  selectedKeys: readonly BuiltinModKey[]
): { manifests: string[]; files: number; totalBytes: number } {
  const all = listFilesRecursive(distDir).filter(isOfflineCopyPath).sort();
  const info = new Map<string, [number, string]>();
  let totalBytes = 0;
  for (const rel of all) {
    const buf = fs.readFileSync(path.join(distDir, ...rel.split('/')));
    info.set(rel, [buf.length, crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16)]);
    totalBytes += buf.length;
  }
  const buildId = crypto
    .createHash('sha1')
    .update(all.map((r) => `${r}:${info.get(r)![1]}`).join('\n'))
    .digest('hex')
    .slice(0, 12);

  const write = (key: string, keep: readonly BuiltinModKey[]) => {
    const rules = pruneRulesFor(keep);
    const files = all
      .filter((rel) => !isPrunedPath(rel, rules))
      .map((rel) => [rel, ...info.get(rel)!] as [string, number, string]);
    const manifest: ModAssetManifestFile = {
      schema: MOD_ASSET_MANIFEST_SCHEMA,
      key,
      buildId,
      totalBytes: files.reduce((n, f) => n + f[1], 0),
      files,
    };
    const name = `mods/${key}.assets.json`;
    fs.mkdirSync(path.join(distDir, 'mods'), { recursive: true });
    fs.writeFileSync(path.join(distDir, ...name.split('/')), JSON.stringify(manifest));
    return name;
  };

  const manifests = [write(CORE_ASSET_MANIFEST_KEY, [])];
  for (const key of selectedKeys) manifests.push(write(key, [key]));
  return { manifests, files: all.length, totalBytes };
}
