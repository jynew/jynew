import fs from 'node:fs';
import path from 'node:path';
import type { ModPackage } from '../src/core/schema/modSchema';
import {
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
  for (const key of ['sample', 'roguelike', 'jyx2'] as const) {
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
  selectedKeys: readonly BuiltinModKey[]
): PruneDistResult {
  const keptSet = new Set<BuiltinModKey>(selectedKeys);
  let removedFiles = 0;
  let removedDirs = 0;

  // 1. Remove unselected MOD package JSONs
  for (const key of ['sample', 'roguelike', 'jyx2'] as const) {
    if (keptSet.has(key)) continue;
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    if (desc.jsonFile) {
      removedFiles += removeFileIfExists(path.join(distDir, 'mods', desc.jsonFile));
    }
  }

  // 2. Sample-exclusive portraits, musics, 3D scenes & store banner
  if (!keptSet.has('sample')) {
    removedDirs += removeDirIfExists(path.join(distDir, 'assets', 'jyx2-3d', 'scenes', 'sample'));
    removedDirs += removeDirIfExists(path.join(distDir, 'assets', 'jyx2', 'sample-head'));
    removedDirs += removeDirIfExists(path.join(distDir, 'assets', 'jyx2', 'sample-musics'));
    removedFiles += removeFileIfExists(path.join(distDir, 'assets', 'jyx2', 'ui', 'sample-banner.png'));
  }

  // 3. Roguelike-exclusive scenes, portraits, musics & cover banners
  if (!keptSet.has('roguelike')) {
    removedDirs += removeDirIfExists(
      path.join(distDir, 'assets', 'jyx2-3d', 'scenes', 'xiastart_roguelike')
    );
    removedDirs += removeDirIfExists(path.join(distDir, 'assets', 'jyx2', 'roguelike-head'));
    removedDirs += removeDirIfExists(path.join(distDir, 'assets', 'jyx2', 'roguelike-musics'));
    removedFiles += removeFileIfExists(path.join(distDir, 'assets', 'jyx2', 'ui', 'roguelike-bg.png'));
    removedFiles += removeFileIfExists(path.join(distDir, 'assets', 'jyx2', 'ui', 'roguelike-banner.png'));
  }

  // 4. JYX2 scenes: prune everything if neither jyx2 nor roguelike selected;
  //    if only roguelike is selected, keep ONLY `Jyx2Battle_*` battle arena files!
  if (!keptSet.has('jyx2')) {
    removedFiles += removeFileIfExists(path.join(distDir, 'assets', 'jyx2', 'ui', 'jyx2-bg.png'));
    removedFiles += removeFileIfExists(path.join(distDir, 'assets', 'jyx2', 'ui', 'jyx2-banner.png'));
    removedFiles += removeFileIfExists(path.join(distDir, 'assets', 'jyx2', 'ui', 'jyx2-logo.png'));
    const jyx2ScenesDir = path.join(distDir, 'assets', 'jyx2-3d', 'scenes', 'jyx2');
    if (fs.existsSync(jyx2ScenesDir)) {
      if (!keptSet.has('roguelike')) {
        removedDirs += removeDirIfExists(jyx2ScenesDir);
      } else {
        for (const entry of fs.readdirSync(jyx2ScenesDir, { withFileTypes: true })) {
          if (entry.name.startsWith('Jyx2Battle_')) continue;
          const target = path.join(jyx2ScenesDir, entry.name);
          if (entry.isDirectory()) {
            removedDirs += removeDirIfExists(target);
          } else {
            removedFiles += removeFileIfExists(target);
          }
        }
      }
    }
  }

  return {
    removedFiles,
    removedDirs,
    keptMods: [...keptSet],
  };
}
