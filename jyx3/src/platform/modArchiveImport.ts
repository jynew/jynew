/**
 * Streaming ZIP archive importer for JYX3 MODs on Web (`Blob.slice` + native `DecompressionStream`).
 *
 * Reads ONLY the ZIP End-of-Central-Directory (EOCD) and Central Directory up front, then
 * extracts one entry at a time so large 200–500 MB MOD archives never hold all assets in JS RAM.
 * Supports:
 * - Multi-file MOD project folders (`mod.manifest.json` + `scenes/` + `events/` + `scripts/` + `assets/`)
 *   with up to 2 wrapper directories (e.g. `my-mod/mod.manifest.json` or `dist/my-mod/mod.manifest.json`).
 * - Single-file portable MODs (`*.jyx3mod.json`, `mod.json`) or `catalog.json` inside a `.zip`,
 *   with optional sibling `assets/**` files.
 */
import { decodeTextBytes } from '../core/editor/zipArchive';
import { t } from '../core/i18n';
import {
  deserializeProjectFilesToMod,
  mergeDiscoveredModelAssets,
} from '../core/mod/modProjectFormat';
import { normalizeModAssetPath } from '../core/store/modAssetPlan';
import {
  guessAssetMimeType,
  notifyModAssetsReplaced,
} from './localWorkspace';
import type { PortableImportProgress, PreparedPortableImport } from './modPortableImport';
import {
  deleteModAssetBlobsByModId,
  moveModAssetBlobs,
  saveModAssetBlob,
} from './storage';

const ZIP_MAGIC = [0x50, 0x4b] as const;
const SEVENZ_MAGIC = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c] as const;
const MAX_TEXT_PROJECT_FILE_BYTES = 16 * 1024 * 1024;
const MAX_CENTRAL_DIR_BYTES = 32 * 1024 * 1024;

let nextArchiveStagingUid = 1;

export function detectArchiveFormat(
  head: Uint8Array,
  fileName?: string
): 'zip' | '7z' | null {
  if (
    head.length >= 6 &&
    SEVENZ_MAGIC.every((b, idx) => head[idx] === b)
  ) {
    return '7z';
  }
  if (
    head.length >= 4 &&
    head[0] === ZIP_MAGIC[0] &&
    head[1] === ZIP_MAGIC[1] &&
    (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07)
  ) {
    return 'zip';
  }
  const lower = (fileName ?? '').trim().toLowerCase();
  if (lower.endsWith('.7z')) return '7z';
  if (lower.endsWith('.zip')) return 'zip';
  return null;
}

interface ZipCentralEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function sanitizeZipEntryPath(raw: string): string | null {
  const norm = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.endsWith('/')) return null;
  const parts = norm.split('/');
  const clean: string[] = [];
  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..' || /^[a-zA-Z]:/.test(seg)) return null;
    clean.push(seg);
  }
  if (clean.length === 0) return null;
  const joined = clean.join('/');
  const lower = joined.toLowerCase();
  if (
    lower.startsWith('__macosx/') ||
    lower.includes('/__macosx/') ||
    lower === '.ds_store' ||
    lower.endsWith('/.ds_store') ||
    lower === 'thumbs.db' ||
    lower.endsWith('/thumbs.db') ||
    lower.startsWith('.git/') ||
    lower.includes('/.git/')
  ) {
    return null;
  }
  return joined;
}

function readZip64Extra(
  cdView: DataView,
  extraStart: number,
  extraLen: number,
  uncomp32: number,
  comp32: number,
  localOff32: number
): { uncompressedSize: number; compressedSize: number; localHeaderOffset: number } {
  let uncompressedSize = uncomp32;
  let compressedSize = comp32;
  let localHeaderOffset = localOff32;
  let pos = extraStart;
  const end = extraStart + extraLen;
  while (pos + 4 <= end) {
    const headerId = cdView.getUint16(pos, true);
    const dataSize = cdView.getUint16(pos + 2, true);
    pos += 4;
    if (headerId === 0x0001 && pos + dataSize <= end) {
      let cur = pos;
      if (uncomp32 === 0xffffffff && cur + 8 <= pos + dataSize) {
        uncompressedSize = Number(cdView.getBigUint64(cur, true));
        cur += 8;
      }
      if (comp32 === 0xffffffff && cur + 8 <= pos + dataSize) {
        compressedSize = Number(cdView.getBigUint64(cur, true));
        cur += 8;
      }
      if (localOff32 === 0xffffffff && cur + 8 <= pos + dataSize) {
        localHeaderOffset = Number(cdView.getBigUint64(cur, true));
      }
      break;
    }
    pos += dataSize;
  }
  return { uncompressedSize, compressedSize, localHeaderOffset };
}

export async function readZipCentralDirectory(file: Blob): Promise<ZipCentralEntry[]> {
  if (file.size < 22) {
    throw new Error(t('ZIP 文件长度无效或已损坏'));
  }
  const tailLen = Math.min(file.size, 65557);
  const tailStart = file.size - tailLen;
  const tailBuf = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
  const tailView = new DataView(tailBuf.buffer, tailBuf.byteOffset, tailBuf.byteLength);

  let eocdLocal = -1;
  for (let pos = tailBuf.length - 22; pos >= 0; pos--) {
    if (tailView.getUint32(pos, true) === 0x06054b50) {
      const commentLen = tailView.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === tailBuf.length) {
        eocdLocal = pos;
        break;
      }
    }
  }
  if (eocdLocal < 0) {
    throw new Error(t('未找到合法的 ZIP 中央目录结束标记 (EOCD)'));
  }

  let totalEntries = tailView.getUint16(eocdLocal + 10, true);
  let centralSize = tailView.getUint32(eocdLocal + 12, true);
  let centralOffset = tailView.getUint32(eocdLocal + 16, true);

  // Support ZIP64 EOCD Locator if standard 32-bit fields overflowed
  if (
    (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) &&
    eocdLocal >= 20 &&
    tailView.getUint32(eocdLocal - 20, true) === 0x07064b50
  ) {
    const zip64EocdOffset = Number(tailView.getBigUint64(eocdLocal - 12, true));
    if (zip64EocdOffset >= 0 && zip64EocdOffset + 56 <= file.size) {
      const z64 = new DataView(await file.slice(zip64EocdOffset, zip64EocdOffset + 56).arrayBuffer());
      if (z64.getUint32(0, true) === 0x06064b50) {
        totalEntries = Number(z64.getBigUint64(32, true));
        centralSize = Number(z64.getBigUint64(40, true));
        centralOffset = Number(z64.getBigUint64(48, true));
      }
    }
  }

  if (centralSize > MAX_CENTRAL_DIR_BYTES || centralOffset + centralSize > file.size) {
    throw new Error(t('ZIP 中央目录偏移越界或过大，文件可能不完整'));
  }

  const cdBytes = new Uint8Array(await file.slice(centralOffset, centralOffset + centralSize).arrayBuffer());
  const cdView = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength);

  const entries: ZipCentralEntry[] = [];
  let cursor = 0;
  for (let idx = 0; idx < totalEntries && cursor + 46 <= cdBytes.length; idx++) {
    if (cdView.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error(t('ZIP 中央目录第 {val} 项签名无效', { val: idx + 1 }));
    }
    const flags = cdView.getUint16(cursor + 8, true);
    const method = cdView.getUint16(cursor + 10, true);
    const comp32 = cdView.getUint32(cursor + 20, true);
    const uncomp32 = cdView.getUint32(cursor + 24, true);
    const nameLen = cdView.getUint16(cursor + 28, true);
    const extraLen = cdView.getUint16(cursor + 30, true);
    const commentLen = cdView.getUint16(cursor + 32, true);
    const localOff32 = cdView.getUint32(cursor + 42, true);

    const nameBytes = cdBytes.subarray(cursor + 46, cursor + 46 + nameLen);
    const isUtf8 = (flags & 0x0800) !== 0;
    const rawName = isUtf8
      ? new TextDecoder('utf-8').decode(nameBytes)
      : decodeTextBytes(nameBytes);
    const extraStart = cursor + 46 + nameLen;
    const dims = readZip64Extra(cdView, extraStart, extraLen, uncomp32, comp32, localOff32);
    cursor += 46 + nameLen + extraLen + commentLen;

    const cleanName = sanitizeZipEntryPath(rawName);
    if (!cleanName) continue;

    entries.push({
      name: cleanName,
      method,
      compressedSize: dims.compressedSize,
      uncompressedSize: dims.uncompressedSize,
      localHeaderOffset: dims.localHeaderOffset,
    });
  }
  return entries;
}

async function extractZipEntryBytes(file: Blob, entry: ZipCentralEntry): Promise<Uint8Array> {
  if (entry.localHeaderOffset + 30 > file.size) {
    throw new Error(t('ZIP 条目「{cleanName}」本地头偏移越界', { cleanName: entry.name }));
  }
  const lhBuf = await file
    .slice(entry.localHeaderOffset, entry.localHeaderOffset + 30)
    .arrayBuffer();
  const lhView = new DataView(lhBuf);
  if (lhView.getUint32(0, true) !== 0x04034b50) {
    throw new Error(t('ZIP 条目「{cleanName}」本地头签名无效', { cleanName: entry.name }));
  }
  const localNameLen = lhView.getUint16(26, true);
  const localExtraLen = lhView.getUint16(28, true);
  const dataStart = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > file.size) {
    throw new Error(t('ZIP 条目「{cleanName}」数据长度越界', { cleanName: entry.name }));
  }

  const slice = file.slice(dataStart, dataEnd);
  if (entry.method === 0) {
    return new Uint8Array(await slice.arrayBuffer());
  }
  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error(t('当前浏览器不支持解压 DEFLATE 压缩的 ZIP 条目'));
    }
    const stream = slice.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error(
    t('ZIP 条目「{cleanName}」使用了暂不支持的压缩方式 ({method})', {
      cleanName: entry.name,
      method: entry.method,
    })
  );
}

interface ArchiveLayout {
  kind: 'project-dir' | 'single-json';
  /** Wrapper directory prefix including trailing slash, or '' if at archive root. */
  rootPrefix: string;
  /** Only set for `single-json`. */
  jsonEntry?: ZipCentralEntry;
}

function detectZipLayout(entries: ZipCentralEntry[]): ArchiveLayout | null {
  // 1. Prefer multi-file project directory containing `mod.manifest.json` (up to 2 wrapper dirs deep)
  const manifests = entries
    .filter((e) => {
      const segs = e.name.split('/');
      return segs[segs.length - 1].toLowerCase() === 'mod.manifest.json' && segs.length <= 3;
    })
    .sort((a, b) => a.name.split('/').length - b.name.split('/').length);
  if (manifests.length > 0) {
    const m = manifests[0];
    const idx = m.name.lastIndexOf('/');
    return {
      kind: 'project-dir',
      rootPrefix: idx >= 0 ? m.name.slice(0, idx + 1) : '',
    };
  }

  // 2. Fall back to single `.jyx3mod.json`, `mod.json`, or `catalog.json` (up to 2 wrapper dirs deep)
  const jsonCandidates = entries
    .filter((e) => {
      const segs = e.name.split('/');
      if (segs.length > 3) return false;
      const lower = segs[segs.length - 1].toLowerCase();
      return lower.endsWith('.jyx3mod.json') || lower === 'mod.json' || lower === 'catalog.json';
    })
    .sort((a, b) => {
      const score = (n: string) => {
        const l = n.toLowerCase();
        if (l.endsWith('.jyx3mod.json')) return 0;
        if (l.endsWith('mod.json')) return 1;
        return 2;
      };
      const sd = score(a.name) - score(b.name);
      return sd !== 0 ? sd : a.name.split('/').length - b.name.split('/').length;
    });

  if (jsonCandidates.length > 0) {
    const picked = jsonCandidates[0];
    const idx = picked.name.lastIndexOf('/');
    return {
      kind: 'single-json',
      rootPrefix: idx >= 0 ? picked.name.slice(0, idx + 1) : '',
      jsonEntry: picked,
    };
  }
  return null;
}

export async function preparePortableModFromZipBlob(
  file: Blob,
  fileName: string,
  onProgress: ((p: PortableImportProgress) => void) | undefined,
  prepareJsonBlob: (
    blob: Blob,
    name: string,
    onProg?: (p: PortableImportProgress) => void
  ) => Promise<PreparedPortableImport>
): Promise<PreparedPortableImport> {
  const entries = await readZipCentralDirectory(file);
  const layout = detectZipLayout(entries);
  if (!layout) {
    throw new Error(
      t('压缩包中未找到可识别的 JYX3 MOD（需要包含 mod.manifest.json、.jyx3mod.json 或 catalog.json）')
    );
  }

  const stagingKey = `_zip_import_${Date.now()}_${nextArchiveStagingUid++}`;
  const stagedPaths: string[] = [];
  const rejected: string[] = [];
  let committed = false;
  let discarded = false;

  const cleanupStaging = async () => {
    if (discarded || stagedPaths.length === 0) {
      discarded = true;
      return;
    }
    discarded = true;
    await deleteModAssetBlobsByModId(stagingKey).catch(() => undefined);
  };

  const commitStagedToMod = async (modId: string) => {
    if (stagedPaths.length === 0) return;
    const res = await moveModAssetBlobs(stagingKey, modId, stagedPaths);
    discarded = true;
    notifyModAssetsReplaced(modId);
    if (res.failed.length > 0) {
      throw new Error(`资源写入失败（${res.failed.length} 个文件，可能存储空间不足）`);
    }
  };

  try {
    const scopedEntries = entries.filter((e) =>
      layout.rootPrefix ? e.name.startsWith(layout.rootPrefix) : true
    );
    const totalBytes = Math.max(
      1,
      scopedEntries.reduce((sum, e) => sum + Math.max(1, e.compressedSize), 0)
    );
    let bytesRead = 0;
    let assetCount = 0;
    let totalAssetBytes = 0;

    if (layout.kind === 'single-json' && layout.jsonEntry) {
      // Extract any sibling `assets/**` files first, then feed the JSON file through the streaming JSON importer.
      const siblingAssets = scopedEntries.filter((e) => {
        if (e === layout.jsonEntry) return false;
        const rel = e.name.slice(layout.rootPrefix.length);
        return rel.toLowerCase().startsWith('assets/');
      });
      for (const ae of siblingAssets) {
        const rel = ae.name.slice(layout.rootPrefix.length);
        const norm = normalizeModAssetPath(rel);
        bytesRead += ae.compressedSize;
        if (!norm) {
          rejected.push(rel);
          continue;
        }
        const bytes = await extractZipEntryBytes(file, ae);
        const copy = bytes.slice().buffer as ArrayBuffer;
        const saved = await saveModAssetBlob(stagingKey, norm, copy, guessAssetMimeType(norm));
        if (saved) {
          stagedPaths.push(norm);
          assetCount++;
          totalAssetBytes += bytes.byteLength;
        } else {
          rejected.push(rel);
        }
        onProgress?.({ bytesRead, totalBytes, assetCount });
      }

      const jsonBytes = await extractZipEntryBytes(file, layout.jsonEntry);
      const innerName = layout.jsonEntry.name.split('/').pop() || fileName;
      const jsonBlob = new Blob([jsonBytes.slice().buffer as ArrayBuffer], {
        type: 'application/json',
      });
      const inner = await prepareJsonBlob(jsonBlob, innerName, (p) => {
        onProgress?.({
          bytesRead: Math.min(totalBytes, bytesRead + p.bytesRead),
          totalBytes: Math.max(totalBytes, bytesRead + p.totalBytes),
          assetCount: assetCount + p.assetCount,
        });
      });

      let mergedRaw = inner.raw;
      if (
        stagedPaths.length > 0 &&
        mergedRaw &&
        typeof mergedRaw === 'object' &&
        !('payload' in (mergedRaw as Record<string, unknown>))
      ) {
        const pkg = mergedRaw as {
          assets?: Parameters<typeof mergeDiscoveredModelAssets>[0];
          ignoredAssetPaths?: string[];
        };
        const mergedAssets = mergeDiscoveredModelAssets(
          pkg.assets,
          stagedPaths.map((p) => ({ path: p, sizeBytes: 0 })),
          pkg.ignoredAssetPaths
        );
        if (mergedAssets.length > 0) {
          mergedRaw = { ...pkg, assets: mergedAssets };
        }
      }

      return {
        raw: mergedRaw,
        baseJson: inner.baseJson,
        fileName,
        assetCount: assetCount + inner.assetCount,
        totalBytes: totalAssetBytes + inner.totalBytes,
        rejected: [...rejected, ...inner.rejected],
        commit: async (modId: string, targetProjectPath?: string) => {
          if (committed) return;
          committed = true;
          await commitStagedToMod(modId);
          await inner.commit(modId, targetProjectPath);
        },
        discard: async () => {
          await cleanupStaging();
          await inner.discard();
        },
      };
    }

    // Case A: Multi-file MOD project folder (`mod.manifest.json` + project text files + `assets/**`)
    const projectFiles: Record<string, string> = {};
    for (const ent of scopedEntries) {
      const rel = ent.name.slice(layout.rootPrefix.length);
      if (!rel) continue;
      bytesRead += ent.compressedSize;

      if (rel.toLowerCase().startsWith('assets/')) {
        const norm = normalizeModAssetPath(rel);
        if (!norm) {
          rejected.push(rel);
          continue;
        }
        const bytes = await extractZipEntryBytes(file, ent);
        const copy = bytes.slice().buffer as ArrayBuffer;
        const saved = await saveModAssetBlob(stagingKey, norm, copy, guessAssetMimeType(norm));
        if (saved) {
          stagedPaths.push(norm);
          assetCount++;
          totalAssetBytes += bytes.byteLength;
        } else {
          rejected.push(rel);
        }
        if (assetCount % 8 === 0) {
          onProgress?.({ bytesRead, totalBytes, assetCount });
        }
        continue;
      }

      if (ent.uncompressedSize > MAX_TEXT_PROJECT_FILE_BYTES) {
        rejected.push(rel);
        continue;
      }
      const bytes = await extractZipEntryBytes(file, ent);
      projectFiles[rel] = decodeTextBytes(bytes);
    }

    const assembled = deserializeProjectFilesToMod(projectFiles);
    if (!assembled.ok) {
      throw new Error(t('压缩包内多文件 MOD 工程解析失败：{error}', { error: assembled.error }));
    }
    const merged = {
      ...assembled.mod,
      assets: mergeDiscoveredModelAssets(
        assembled.mod.assets,
        stagedPaths.map((p) => ({ path: p })),
        assembled.mod.ignoredAssetPaths
      ),
    };
    const baseJson = JSON.stringify(merged);
    onProgress?.({ bytesRead: totalBytes, totalBytes, assetCount });

    return {
      raw: merged,
      baseJson,
      fileName,
      assetCount,
      totalBytes: totalAssetBytes,
      rejected,
      commit: async (modId: string) => {
        if (committed) return;
        committed = true;
        await commitStagedToMod(modId);
      },
      discard: cleanupStaging,
    };
  } catch (err) {
    await cleanupStaging();
    throw err;
  }
}
