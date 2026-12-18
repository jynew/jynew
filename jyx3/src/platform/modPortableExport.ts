/**
 * Shareable single-file MOD export / import.
 *
 * Export reads every custom `assets/...` file the MOD refers to from its workspace and embeds it
 * in `bundledAssets`, so the one `.jyx3mod.json` a creator sends works on another device.
 * Import unpacks those files into the MOD's asset storage before the package is saved.
 */
import {
  collectModAssetPaths,
  encodeAssetDataUrl,
  splitBundledAssets,
} from '../core/mod/modBundle';
import type { ModPackage } from '../core/schema/modSchema';
import {
  readLocalProjectAssetBytes,
  stageBundledModAssets,
  type LocalProjectBinding,
} from './localWorkspace';
import { downloadJsonFile } from './storage';

export interface PortableExportResult {
  pkg: ModPackage;
  bundledCount: number;
  totalBytes: number;
  /** Referenced `assets/...` files that could not be read (exported without them). */
  missing: string[];
}

function gltfDependencyPaths(gltfText: string, gltfPath: string): string[] {
  try {
    const doc = JSON.parse(gltfText) as {
      buffers?: Array<{ uri?: string }>;
      images?: Array<{ uri?: string }>;
    };
    const dir = gltfPath.slice(0, gltfPath.lastIndexOf('/') + 1);
    const out: string[] = [];
    for (const ref of [...(doc.buffers ?? []), ...(doc.images ?? [])]) {
      if (!ref?.uri || /^[a-z]+:/i.test(ref.uri) || ref.uri.startsWith('/')) continue;
      const parts: string[] = [];
      for (const seg of `${dir}${decodeURIComponent(ref.uri)}`.split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') parts.pop();
        else parts.push(seg);
      }
      const joined = parts.join('/');
      if (joined.startsWith('assets/')) out.push(joined);
    }
    return out;
  } catch {
    return [];
  }
}

/** Builds a self-contained package: the MOD plus every custom asset file it uses. */
export async function buildPortableModPackage(
  mod: ModPackage,
  binding: LocalProjectBinding | null,
  onProgress?: (done: number, total: number) => void
): Promise<PortableExportResult> {
  const { bundledAssets: _old, ...plain } = mod;
  const queue = collectModAssetPaths(plain as ModPackage);
  const seen = new Set(queue);
  const bundled: Record<string, string> = {};
  const missing: string[] = [];
  let totalBytes = 0;
  let done = 0;

  while (queue.length > 0) {
    const rel = queue.shift()!;
    onProgress?.(done, done + queue.length + 1);
    const hit = await readLocalProjectAssetBytes(binding, mod.meta.id, rel);
    done++;
    if (!hit) {
      missing.push(rel);
      continue;
    }
    const bytes = new Uint8Array(hit.buffer);
    totalBytes += bytes.byteLength;
    bundled[rel] = encodeAssetDataUrl(bytes, hit.mimeType);
    if (rel.toLowerCase().endsWith('.gltf')) {
      for (const dep of gltfDependencyPaths(new TextDecoder().decode(bytes), rel)) {
        if (!seen.has(dep)) {
          seen.add(dep);
          queue.push(dep);
        }
      }
    }
  }
  onProgress?.(done, done);

  const pkg: ModPackage =
    Object.keys(bundled).length > 0
      ? { ...(plain as ModPackage), bundledAssets: bundled }
      : (plain as ModPackage);
  return { pkg, bundledCount: Object.keys(bundled).length, totalBytes, missing };
}

export function portableExportFileName(mod: ModPackage): string {
  const id = (mod.meta.id || 'jyx3-mod').replace(/[\\/:*?"<>|]+/g, '_');
  const version = (mod.meta.version || '').replace(/[^\w.-]+/g, '');
  return version ? `${id}-v${version}.jyx3mod.json` : `${id}.jyx3mod.json`;
}

/** Builds and downloads the shareable file. */
export async function downloadPortableMod(
  mod: ModPackage,
  binding: LocalProjectBinding | null,
  onProgress?: (done: number, total: number) => void
): Promise<PortableExportResult & { fileName: string }> {
  const res = await buildPortableModPackage(mod, binding, onProgress);
  const fileName = portableExportFileName(mod);
  downloadJsonFile(fileName, res.pkg);
  return { ...res, fileName };
}

/**
 * Import side: moves embedded files into the MOD's asset storage and returns the package without
 * `bundledAssets`. A package without embedded files is returned unchanged.
 */
export async function unpackBundledModAssets(mod: ModPackage): Promise<{
  mod: ModPackage;
  assetCount: number;
  rejected: string[];
}> {
  const split = splitBundledAssets(mod);
  if (split.files.length === 0) {
    return { mod: split.mod, assetCount: 0, rejected: split.rejected };
  }
  const assetCount = await stageBundledModAssets(split.mod.meta.id, split.files);
  return { mod: split.mod, assetCount, rejected: split.rejected };
}
