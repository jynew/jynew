/**
 * Shareable single-file MOD export / import.
 *
 * Export reads every custom `assets/...` file the MOD refers to from its workspace and embeds it
 * in `bundledAssets`, so the one `.jyx3mod.json` a creator sends works on another device.
 * Supports both shared (plain editable) and protected (encrypted, play-only) modes, and streams
 * assets directly to disk on Tauri desktop / File System Access API browsers to avoid OOM on
 * large MODs (e.g. hundreds of MB of custom assets).
 * Import unpacks those files into the MOD's asset storage before the package is saved.
 */
import {
  collectModAssetPaths,
  encodeAssetDataUrl,
  splitBundledAssets,
} from '../core/mod/modBundle';
import { packProtectedModEnvelope } from '../core/mod/modProtection';
import type { ModPackage } from '../core/schema/modSchema';
import {
  readLocalProjectAssetBytes,
  stageBundledModAssets,
  type LocalProjectBinding,
} from './localWorkspace';
import { downloadBlobFile, isTauriRuntime } from './storage';

export type PortableExportMode = 'shared' | 'protected';

export interface PortableExportOptions {
  mode?: PortableExportMode;
  editPassword?: string;
  onProgress?: (done: number, total: number) => void;
}

export interface PortableExportResult {
  pkg: ModPackage;
  bundledCount: number;
  totalBytes: number;
  /** Referenced `assets/...` files that could not be read (exported without them). */
  missing: string[];
}

export interface PortableDownloadResult {
  cancelled?: boolean;
  fileName: string;
  savedPath?: string;
  mode: PortableExportMode;
  bundledCount: number;
  totalBytes: number;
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

const SKYBOX_FACE_NAMES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

/**
 * Returns additional sidecar / referenced asset paths discovered from a scene `.glb` or `.meta.json`
 * so `.jyx3mod.json` exports include dynamically loaded battle maps' metadata, terrain splats, and skyboxes.
 */
export function collectSceneSidecarCandidates(
  relPath: string,
  bytes?: Uint8Array
): { optional: string[] } {
  const lower = relPath.toLowerCase();
  const optional: string[] = [];
  const pushUnique = (raw?: string) => {
    if (!raw || typeof raw !== 'string') return;
    const clean = raw.replace(/\\/g, '/').replace(/^\/+/, '').split(/[?#]/)[0];
    if (!clean || /^https?:\/\//i.test(clean) || /^data:/i.test(clean)) return;
    if (!optional.includes(clean)) optional.push(clean);
  };

  if (lower.endsWith('.glb')) {
    const base = relPath.slice(0, -4);
    pushUnique(`${base}.meta.json`);
    pushUnique(`${base}.terrain-v1.bin`);
  } else if (lower.endsWith('.meta.json') && bytes) {
    try {
      const meta = JSON.parse(new TextDecoder().decode(bytes)) as {
        terrainSplat?: { splatUrls?: string[]; layers?: Array<{ url?: string }> };
        skybox?: { baseUrl?: string; ext?: string } | null;
      };
      for (const u of meta.terrainSplat?.splatUrls ?? []) pushUnique(u);
      for (const layer of meta.terrainSplat?.layers ?? []) pushUnique(layer?.url);
      if (meta.skybox?.baseUrl) {
        const ext = meta.skybox.ext ? (meta.skybox.ext.startsWith('.') ? meta.skybox.ext : `.${meta.skybox.ext}`) : '.png';
        const base = meta.skybox.baseUrl.replace(/\/+$/, '');
        for (const f of SKYBOX_FACE_NAMES) {
          pushUnique(`${base}_${f}${ext}`);
          pushUnique(`${base}/${f}${ext}`);
        }
      }
    } catch {
      // ignore malformed meta json
    }
  }
  return { optional };
}

/** Builds a self-contained package in memory (kept for tests & small packages). */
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
  const optionalSet = new Set<string>();
  let totalBytes = 0;
  let done = 0;

  while (queue.length > 0) {
    const rel = queue.shift()!;
    onProgress?.(done, done + queue.length + 1);
    const hit = await readLocalProjectAssetBytes(binding, mod.meta.id, rel);
    done++;
    if (!hit) {
      if (!optionalSet.has(rel)) missing.push(rel);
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
    } else {
      for (const dep of collectSceneSidecarCandidates(rel, bytes).optional) {
        if (!seen.has(dep)) {
          seen.add(dep);
          optionalSet.add(dep);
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

export function supportsExportPathPicker(): boolean {
  if (isTauriRuntime()) return true;
  return typeof window !== 'undefined' && typeof (window as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
}

function stripClosingBrace(json: string): string {
  const trimmed = json.trimEnd();
  return trimmed.endsWith('}') ? trimmed.slice(0, -1).trimEnd() : trimmed;
}

/**
 * Builds and exports a portable `.jyx3mod.json`:
 * - On Tauri desktop: prompts native save dialog first, then streams directly in Rust (no JS OOM).
 * - On Web with `showSaveFilePicker`: prompts save picker first, then streams chunks to disk.
 * - Fallback Web: assembles chunked `BlobPart[]` (avoids single 500 MB V8 string ceiling).
 */
export async function downloadPortableMod(
  mod: ModPackage,
  binding: LocalProjectBinding | null,
  onProgressOrOpts?: ((done: number, total: number) => void) | PortableExportOptions
): Promise<PortableDownloadResult> {
  const opts: PortableExportOptions =
    typeof onProgressOrOpts === 'function' ? { onProgress: onProgressOrOpts } : (onProgressOrOpts ?? {});
  const mode: PortableExportMode = opts.mode ?? 'shared';
  const onProgress = opts.onProgress;
  const fileName = portableExportFileName(mod);

  const { bundledAssets: _old, ...plain } = mod;
  const assetPaths = collectModAssetPaths(plain as ModPackage);
  const baseObj =
    mode === 'protected'
      ? packProtectedModEnvelope(plain as ModPackage, { editPassword: opts.editPassword })
      : (plain as ModPackage);
  const baseJson = JSON.stringify(baseObj, null, mode === 'protected' ? 0 : 2);

  // 1) Tauri desktop native streaming export
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    const pickedPath = await invoke<string | null>('pick_export_file_path', { defaultName: fileName });
    if (!pickedPath) {
      return { cancelled: true, fileName, mode, bundledCount: 0, totalBytes: 0, missing: [] };
    }
    const unlisten = await listen<{ done: number; total: number }>('mod-export-progress', (ev) => {
      if (ev.payload) onProgress?.(ev.payload.done, ev.payload.total);
    });
    try {
      const diskProject = binding?.backend === 'disk-path' && binding.format === 'directory';
      let resp: {
        outputPath: string;
        bundledCount: number;
        totalBytes: number;
        missing: string[];
      };
      if (diskProject) {
        resp = await invoke<typeof resp>('export_portable_mod_file', {
          req: {
            projectPath: binding.projectPath,
            outputPath: pickedPath,
            baseJson,
            assetPaths,
            inlineFallbackAssets: {},
          },
        });
      } else {
        const sessionId = await invoke<string>('export_portable_mod_begin', {
          outputPath: pickedPath,
          baseJson,
        });
        try {
          const queue = [...assetPaths];
          const seen = new Set(queue);
          const optionalSet = new Set<string>();
          const missing: string[] = [];
          let done = 0;
          while (queue.length > 0) {
            const rel = queue.shift()!;
            onProgress?.(done, done + queue.length + 1);
            const hit = await readLocalProjectAssetBytes(binding, mod.meta.id, rel);
            done++;
            if (!hit) {
              if (!optionalSet.has(rel)) missing.push(rel);
              continue;
            }
            const bytes = new Uint8Array(hit.buffer);
            await invoke<void>('export_portable_mod_append_asset', {
              sessionId,
              relPath: rel,
              mimeType: hit.mimeType,
              bytes: Array.from(bytes),
            });
            if (rel.toLowerCase().endsWith('.gltf')) {
              for (const dep of gltfDependencyPaths(new TextDecoder().decode(bytes), rel)) {
                if (!seen.has(dep)) {
                  seen.add(dep);
                  queue.push(dep);
                }
              }
            } else {
              for (const dep of collectSceneSidecarCandidates(rel, bytes).optional) {
                if (!seen.has(dep)) {
                  seen.add(dep);
                  optionalSet.add(dep);
                  queue.push(dep);
                }
              }
            }
          }
          onProgress?.(done, done);
          resp = await invoke<typeof resp>('export_portable_mod_finish', {
            sessionId,
            missing,
          });
        } catch (err) {
          await invoke<void>('export_portable_mod_abort', { sessionId }).catch(() => undefined);
          throw err;
        }
      }
      return {
        fileName: resp.outputPath.split(/[\\/]/).pop() || fileName,
        savedPath: resp.outputPath,
        mode,
        bundledCount: resp.bundledCount,
        totalBytes: resp.totalBytes,
        missing: resp.missing,
      };
    } finally {
      unlisten();
    }
  }

  // 2) Web File System Access API streaming write
  type SavePickerFn = (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
  const picker =
    typeof window !== 'undefined'
      ? (window as unknown as { showSaveFilePicker?: SavePickerFn }).showSaveFilePicker
      : undefined;

  let writable: FileSystemWritableFileStream | null = null;
  let chosenName = fileName;
  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: fileName,
        types: [{ description: 'JYX3 MOD', accept: { 'application/json': ['.json'] } }],
      });
      chosenName = handle.name || fileName;
      writable = await handle.createWritable();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return { cancelled: true, fileName, mode, bundledCount: 0, totalBytes: 0, missing: [] };
      }
      writable = null;
    }
  }

  const parts: BlobPart[] = [];
  const writeChunk = async (chunk: string) => {
    if (writable) await writable.write(chunk);
    else parts.push(chunk);
  };

  try {
    await writeChunk(stripClosingBrace(baseJson));
    const queue = [...assetPaths];
    const seen = new Set(queue);
    const missing: string[] = [];
    let bundledCount = 0;
    let totalBytes = 0;
    let done = 0;

    const optionalSet = new Set<string>();
    while (queue.length > 0) {
      const rel = queue.shift()!;
      onProgress?.(done, done + queue.length + 1);
      const hit = await readLocalProjectAssetBytes(binding, mod.meta.id, rel);
      done++;
      if (!hit) {
        if (!optionalSet.has(rel)) missing.push(rel);
        continue;
      }
      const bytes = new Uint8Array(hit.buffer);
      totalBytes += bytes.byteLength;
      const dataUrl = encodeAssetDataUrl(bytes, hit.mimeType);
      await writeChunk(bundledCount === 0 ? ',\n  "bundledAssets": {\n' : ',\n');
      await writeChunk(`    ${JSON.stringify(rel)}: ${JSON.stringify(dataUrl)}`);
      bundledCount++;
      if (rel.toLowerCase().endsWith('.gltf')) {
        for (const dep of gltfDependencyPaths(new TextDecoder().decode(bytes), rel)) {
          if (!seen.has(dep)) {
            seen.add(dep);
            queue.push(dep);
          }
        }
      } else {
        for (const dep of collectSceneSidecarCandidates(rel, bytes).optional) {
          if (!seen.has(dep)) {
            seen.add(dep);
            optionalSet.add(dep);
            queue.push(dep);
          }
        }
      }
    }
    await writeChunk(bundledCount > 0 ? '\n  }\n}\n' : '\n}\n');
    onProgress?.(done, done);

    if (writable) {
      await writable.close();
      return { fileName: chosenName, savedPath: chosenName, mode, bundledCount, totalBytes, missing };
    }
    const blob = new Blob(parts, { type: 'application/json;charset=utf-8' });
    downloadBlobFile(fileName, blob);
    return { fileName, mode, bundledCount, totalBytes, missing };
  } catch (err) {
    if (writable) await writable.abort().catch(() => undefined);
    throw err;
  }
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
