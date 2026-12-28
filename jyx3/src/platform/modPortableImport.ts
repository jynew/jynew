/**
 * Streaming single-file `.jyx3mod.json` importer.
 *
 * V8 / WebView2 caps JavaScript strings at ~512 MiB (`0x1fffffe8` chars). Calling `file.text()`
 * on a 531 MB bundled MOD throws `RangeError` (previously swallowed as "JSON 解析失败").
 * - On Tauri desktop: prompts a native open dialog and streams + base64-decodes `bundledAssets`
 *   directly in Rust into `app_data_dir/mod-assets/`, keeping JS memory minimal.
 * - On Web: reads `File` / `Blob` in 4 MiB chunks with a byte-level JSON splitter, streaming each
 *   embedded `assets/...` entry directly into IndexedDB staging without calling `file.text()`.
 */
import {
  deserializeProjectFilesToMod,
  mergeDiscoveredModelAssets,
} from '../core/mod/modProjectFormat';
import { normalizeModAssetPath } from '../core/store/modAssetPlan';
import { t } from '../core/i18n';
import {
  clearAssetBlobUrlCache,
  guessAssetMimeType,
  invalidateTauriStagedAssetsCache,
} from './localWorkspace';
import {
  detectArchiveFormat,
  preparePortableModFromZipBlob,
} from './modArchiveImport';
import {
  deleteModAssetBlob,
  deleteModAssetBlobsByModId,
  isTauriRuntime,
  listModAssetBlobs,
  saveModAssetBlob,
} from './storage';

export interface PortableImportProgress {
  bytesRead: number;
  totalBytes: number;
  assetCount: number;
}

export interface PreparedPortableImport {
  raw: unknown;
  baseJson: string;
  fileName: string;
  assetCount: number;
  totalBytes: number;
  rejected: string[];
  /** Commits staged assets into the final MOD (or disk project directory when provided). */
  commit: (modId: string, targetProjectPath?: string) => Promise<void>;
  /** Cleans up staged assets on cancel or validation failure. */
  discard: () => Promise<void>;
}

export type TauriPickImportResult =
  | { cancelled: true }
  | ({ cancelled: false } & PreparedPortableImport);

const CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_BASE_JSON_BYTES = 128 * 1024 * 1024;
const MAX_ARRAY_JSON_BYTES = 64 * 1024 * 1024;
const UTF8_DECODER = new TextDecoder('utf-8');
const UTF8_ENCODER = new TextEncoder();

let nextWebImportUid = 1;

function b64Val(b: number): number {
  if (b >= 65 && b <= 90) return b - 65; // A-Z
  if (b >= 97 && b <= 122) return b - 71; // a-z
  if (b >= 48 && b <= 57) return b + 4; // 0-9
  if (b === 43 || b === 45) return 62; // + -
  if (b === 47 || b === 95) return 63; // / _
  return -1;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

class BlobByteReader {
  private readonly file: Blob;
  private offset = 0;
  private buf: Uint8Array = new Uint8Array(0);
  private pos = 0;
  public bytesRead = 0;

  constructor(file: Blob) {
    this.file = file;
  }

  public get totalBytes(): number {
    return this.file.size;
  }

  private async fill(): Promise<boolean> {
    if (this.pos < this.buf.length) return true;
    if (this.offset >= this.file.size) return false;
    const end = Math.min(this.offset + CHUNK_BYTES, this.file.size);
    const ab = await this.file.slice(this.offset, end).arrayBuffer();
    this.offset = end;
    this.buf = new Uint8Array(ab);
    this.pos = 0;
    return this.buf.length > 0;
  }

  public async peek(): Promise<number> {
    if (!(await this.fill())) return -1;
    return this.buf[this.pos];
  }

  public async nextByte(): Promise<number> {
    if (!(await this.fill())) return -1;
    this.bytesRead++;
    return this.buf[this.pos++];
  }

  public async expectByte(ctx: string): Promise<number> {
    const b = await this.nextByte();
    if (b < 0) throw new Error(`JSON 意外结束：${ctx}`);
    return b;
  }

  public async skipWs(): Promise<number> {
    while (true) {
      const b = await this.peek();
      if (b < 0) return -1;
      if (b === 32 || b === 9 || b === 13 || b === 10) {
        this.pos++;
        this.bytesRead++;
      } else {
        return b;
      }
    }
  }

  public async readJsonStringRaw(out: Uint8Array[], state: { len: number }, maxLen: number): Promise<void> {
    const first = await this.expectByte('期待字符串起始引号');
    if (first !== 34) throw new Error(`期待字符串起始引号 '"'，实际 byte=${first}`);
    out.push(new Uint8Array([34]));
    state.len += 1;
    let escaped = false;
    while (true) {
      if (!(await this.fill())) throw new Error('JSON 字符串未闭合');
      const start = this.pos;
      while (this.pos < this.buf.length) {
        const b = this.buf[this.pos++];
        this.bytesRead++;
        if (escaped) {
          escaped = false;
          continue;
        }
        if (b === 92) {
          escaped = true;
        } else if (b === 34) {
          const slice = this.buf.slice(start, this.pos);
          state.len += slice.byteLength;
          if (state.len > maxLen) throw new Error('JSON 字段超出内存安全上限');
          out.push(slice);
          return;
        }
      }
      const slice = this.buf.slice(start, this.buf.length);
      state.len += slice.byteLength;
      if (state.len > maxLen) throw new Error('JSON 字段超出内存安全上限');
      out.push(slice);
    }
  }

  public async readJsonStringDecoded(maxRawLen: number): Promise<string> {
    const parts: Uint8Array[] = [];
    const state = { len: 0 };
    await this.readJsonStringRaw(parts, state, maxRawLen);
    const bytes = concatUint8Arrays(parts);
    return JSON.parse(UTF8_DECODER.decode(bytes)) as string;
  }

  public async skipJsonString(): Promise<void> {
    const first = await this.expectByte('期待字符串起始引号');
    if (first !== 34) throw new Error(`期待字符串起始引号 '"'，实际 byte=${first}`);
    let escaped = false;
    while (true) {
      if (!(await this.fill())) throw new Error('JSON 字符串未闭合');
      while (this.pos < this.buf.length) {
        const b = this.buf[this.pos++];
        this.bytesRead++;
        if (escaped) escaped = false;
        else if (b === 92) escaped = true;
        else if (b === 34) return;
      }
    }
  }

  public async skipJsonValue(): Promise<void> {
    const first = await this.skipWs();
    if (first < 0) throw new Error('JSON 意外结束：期待值');
    if (first === 34) {
      await this.skipJsonString();
      return;
    }
    if (first === 123 || first === 91) {
      const stack: number[] = [first];
      this.pos++;
      this.bytesRead++;
      let inStr = false;
      let escaped = false;
      while (stack.length > 0) {
        if (!(await this.fill())) throw new Error('JSON 嵌套结构未闭合');
        const top = stack[stack.length - 1];
        while (this.pos < this.buf.length) {
          const b = this.buf[this.pos++];
          this.bytesRead++;
          if (inStr) {
            if (escaped) escaped = false;
            else if (b === 92) escaped = true;
            else if (b === 34) inStr = false;
            continue;
          }
          if (b === 34) {
            inStr = true;
          } else if (b === 123 || b === 91) {
            stack.push(b);
            break;
          } else if ((b === 125 && top === 123) || (b === 93 && top === 91)) {
            stack.pop();
            break;
          } else if (b === 125 || b === 93) {
            throw new Error('JSON 括号不匹配');
          }
        }
      }
      return;
    }
    while (true) {
      const b = await this.peek();
      if (b < 0 || b === 44 || b === 125 || b === 93 || b === 32 || b === 9 || b === 13 || b === 10) {
        break;
      }
      this.pos++;
      this.bytesRead++;
    }
  }

  public async copyJsonValueRaw(out: Uint8Array[], state: { len: number }, maxLen: number): Promise<void> {
    const first = await this.skipWs();
    if (first < 0) throw new Error('JSON 意外结束：期待值');
    if (first === 34) {
      await this.readJsonStringRaw(out, state, maxLen);
      return;
    }
    if (first === 123 || first === 91) {
      const stack: number[] = [first];
      this.pos++;
      this.bytesRead++;
      state.len += 1;
      if (state.len > maxLen) throw new Error('JSON 基础数据超出内存安全上限');
      out.push(new Uint8Array([first]));
      let inStr = false;
      let escaped = false;
      while (stack.length > 0) {
        if (!(await this.fill())) throw new Error('JSON 嵌套结构未闭合');
        const top = stack[stack.length - 1];
        const start = this.pos;
        let stopped = false;
        while (this.pos < this.buf.length) {
          const b = this.buf[this.pos++];
          this.bytesRead++;
          if (inStr) {
            if (escaped) escaped = false;
            else if (b === 92) escaped = true;
            else if (b === 34) inStr = false;
            continue;
          }
          if (b === 34) {
            inStr = true;
          } else if (b === 123 || b === 91) {
            stack.push(b);
            stopped = true;
            break;
          } else if ((b === 125 && top === 123) || (b === 93 && top === 91)) {
            stack.pop();
            stopped = true;
            break;
          } else if (b === 125 || b === 93) {
            throw new Error('JSON 括号不匹配');
          }
        }
        const end = stopped ? this.pos : this.buf.length;
        const slice = this.buf.slice(start, end);
        state.len += slice.byteLength;
        if (state.len > maxLen) throw new Error('JSON 基础数据超出内存安全上限');
        out.push(slice);
      }
      return;
    }
    const prim: number[] = [];
    while (true) {
      const b = await this.peek();
      if (b < 0 || b === 44 || b === 125 || b === 93 || b === 32 || b === 9 || b === 13 || b === 10) {
        break;
      }
      prim.push(b);
      this.pos++;
      this.bytesRead++;
      if (state.len + prim.length > maxLen) throw new Error('JSON 基础数据超出内存安全上限');
    }
    if (prim.length === 0) throw new Error('JSON 语法错误：无效的值');
    state.len += prim.length;
    out.push(new Uint8Array(prim));
  }

  public async decodeDataUrlString(): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
    const first = await this.expectByte('期待 data URL 起始引号');
    if (first !== 34) throw new Error('期待 data URL 字符串');
    const header: number[] = [];
    let escaped = false;
    let foundComma = false;
    while (true) {
      const b = await this.nextByte();
      if (b < 0) throw new Error('data URL 字符串未闭合');
      if (escaped) {
        escaped = false;
        header.push(b);
        continue;
      }
      if (b === 92) {
        escaped = true;
        continue;
      }
      if (b === 34) return null;
      if (b === 44) {
        foundComma = true;
        break;
      }
      header.push(b);
      if (header.length > 256) {
        while (true) {
          const cb = await this.nextByte();
          if (cb < 0) throw new Error('JSON 字符串未闭合');
          if (cb === 92) await this.nextByte();
          else if (cb === 34) return null;
        }
      }
    }
    if (!foundComma) return null;
    const headerStr = UTF8_DECODER.decode(new Uint8Array(header));
    const m = /^data:([^;,]*)(;[^,]*)?$/i.exec(headerStr);
    if (!m || !/;base64/i.test(m[2] ?? '')) {
      while (true) {
        const cb = await this.nextByte();
        if (cb < 0) throw new Error('JSON 字符串未闭合');
        if (cb === 92) await this.nextByte();
        else if (cb === 34) return null;
      }
    }
    const mimeType = m[1] || 'application/octet-stream';

    const outChunks: Uint8Array[] = [];
    let cur = new Uint8Array(64 * 1024);
    let curLen = 0;
    const pushOut = (byte: number) => {
      if (curLen >= cur.length) {
        outChunks.push(cur);
        cur = new Uint8Array(64 * 1024);
        curLen = 0;
      }
      cur[curLen++] = byte;
    };

    const quad = [0, 0, 0, 0];
    let qlen = 0;
    let pad = 0;
    const flushQuad = () => {
      pushOut((quad[0] << 2) | (quad[1] >> 4));
      if (pad < 2) pushOut(((quad[1] & 15) << 4) | (quad[2] >> 2));
      if (pad === 0) pushOut(((quad[2] & 3) << 6) | quad[3]);
      qlen = 0;
      pad = 0;
    };

    let esc = false;
    while (true) {
      const b = await this.nextByte();
      if (b < 0) throw new Error('bundledAssets base64 字符串未闭合');
      let ch = b;
      if (esc) {
        esc = false;
        if (b === 47) ch = 47; // \/
      } else if (b === 92) {
        esc = true;
        continue;
      } else if (b === 34) {
        break;
      }
      const v = b64Val(ch);
      if (v >= 0) {
        quad[qlen++] = v;
        if (qlen === 4) flushQuad();
      } else if (ch === 61) {
        quad[qlen++] = 0;
        pad++;
        if (qlen === 4) flushQuad();
      }
    }
    if (qlen >= 2) {
      while (qlen < 4) {
        quad[qlen++] = 0;
        pad++;
      }
      flushQuad();
    }
    if (curLen > 0) outChunks.push(cur.subarray(0, curLen));
    return { bytes: concatUint8Arrays(outChunks), mimeType };
  }
}

/**
 * Pure Web / `Blob` streaming importer: supports `.jyx3mod.json`, `.json`, and `.zip` archives.
 * Never calls `file.text()` on large bundled MODs; staged assets write straight to IndexedDB.
 */
export async function preparePortableModFromFile(
  file: Blob,
  fileName: string,
  onProgress?: (p: PortableImportProgress) => void
): Promise<PreparedPortableImport> {
  const headBytes = new Uint8Array(await file.slice(0, Math.min(8, file.size)).arrayBuffer());
  const archiveFmt = detectArchiveFormat(headBytes, fileName);
  if (archiveFmt === '7z') {
    throw new Error(
      t('网页版暂不支持直接解压 .7z 压缩包，请使用桌面版客户端导入 .7z，或在本地转为 .zip / .jyx3mod.json 后再导入。')
    );
  }
  if (archiveFmt === 'zip') {
    return preparePortableModFromZipBlob(file, fileName, onProgress, preparePortableModFromJsonBlob);
  }
  return preparePortableModFromJsonBlob(file, fileName, onProgress);
}

async function preparePortableModFromJsonBlob(
  file: Blob,
  fileName: string,
  onProgress?: (p: PortableImportProgress) => void
): Promise<PreparedPortableImport> {
  const reader = new BlobByteReader(file);
  const stagingKey = `_import_${Date.now()}_${nextWebImportUid++}`;
  const stagedPaths: string[] = [];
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

  try {
    // Skip optional UTF-8 BOM
    if ((await reader.peek()) === 0xef) {
      const b1 = await reader.nextByte();
      const b2 = await reader.nextByte();
      const b3 = await reader.nextByte();
      if (b1 !== 0xef || b2 !== 0xbb || b3 !== 0xbf) {
        throw new Error('无效的 UTF-8 字节序列');
      }
    }

    const first = await reader.skipWs();
    if (first < 0) throw new Error('文件为空，不是有效的 JSON');

    if (first === 91) {
      // Compatibility: plain array JSON (e.g. subscription list).
      if (file.size > MAX_ARRAY_JSON_BYTES) {
        throw new Error('数组 JSON 文件过大，无法导入');
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const baseJson = UTF8_DECODER.decode(bytes).replace(/^\uFEFF/, '');
      const raw = JSON.parse(baseJson) as unknown;
      onProgress?.({ bytesRead: file.size, totalBytes: file.size, assetCount: 0 });
      return {
        raw,
        baseJson,
        fileName,
        assetCount: 0,
        totalBytes: 0,
        rejected: [],
        commit: async () => {
          committed = true;
        },
        discard: async () => {
          discarded = true;
        },
      };
    }

    if (first !== 123) throw new Error('文件不是合法的 JSON 对象');
    await reader.nextByte();

    const baseParts: Uint8Array[] = [new Uint8Array([123])];
    const baseState = { len: 1 };
    let hasBaseField = false;
    let assetCount = 0;
    let totalAssetBytes = 0;
    const rejected: string[] = [];
    let lastReport = 0;

    while (true) {
      const ch = await reader.skipWs();
      if (ch < 0) throw new Error('JSON 对象未闭合');
      if (ch === 125) {
        await reader.nextByte();
        break;
      }
      if (ch !== 34) throw new Error(`期待顶层 JSON 字段名，实际 byte=${ch}`);
      const key = await reader.readJsonStringDecoded(4096);
      const colon = await reader.skipWs();
      if (colon !== 58) throw new Error(`期待冒号 ':'，实际 byte=${colon}`);
      await reader.nextByte();

      if (key === 'bundledAssets') {
        const vstart = await reader.skipWs();
        if (vstart === 123) {
          await reader.nextByte();
          while (true) {
            const ach = await reader.skipWs();
            if (ach < 0) throw new Error('bundledAssets 对象未闭合');
            if (ach === 125) {
              await reader.nextByte();
              break;
            }
            if (ach !== 34) throw new Error(`bundledAssets 期待资源路径字符串，实际 byte=${ach}`);
            const relRaw = await reader.readJsonStringDecoded(8192);
            const acolon = await reader.skipWs();
            if (acolon !== 58) throw new Error(`bundledAssets 期待冒号 ':'，实际 byte=${acolon}`);
            await reader.nextByte();
            const aval = await reader.skipWs();
            const norm = normalizeModAssetPath(relRaw);
            if (norm && aval === 34) {
              const decoded = await reader.decodeDataUrlString();
              if (decoded) {
                const copy = decoded.bytes.slice().buffer as ArrayBuffer;
                const mime =
                  decoded.mimeType && decoded.mimeType !== 'application/octet-stream'
                    ? decoded.mimeType
                    : guessAssetMimeType(norm);
                const saved = await saveModAssetBlob(stagingKey, norm, copy, mime);
                if (saved) {
                  stagedPaths.push(norm);
                  assetCount++;
                  totalAssetBytes += decoded.bytes.byteLength;
                } else {
                  rejected.push(relRaw);
                }
              } else {
                rejected.push(relRaw);
              }
            } else {
              await reader.skipJsonValue();
              rejected.push(relRaw);
            }

            if (reader.bytesRead - lastReport >= 2 * 1024 * 1024 || assetCount % 16 === 0) {
              lastReport = reader.bytesRead;
              onProgress?.({ bytesRead: reader.bytesRead, totalBytes: reader.totalBytes, assetCount });
            }

            const asep = await reader.skipWs();
            if (asep === 44) {
              await reader.nextByte();
              continue;
            }
            if (asep === 125) {
              await reader.nextByte();
              break;
            }
            throw new Error(`bundledAssets 期待 ',' 或 '}'，实际 byte=${asep}`);
          }
        } else {
          await reader.skipJsonValue();
        }
      } else {
        if (hasBaseField) {
          baseParts.push(new Uint8Array([44]));
          baseState.len += 1;
        }
        const escapedKey = UTF8_ENCODER.encode(JSON.stringify(key) + ':');
        baseState.len += escapedKey.byteLength;
        if (baseState.len > MAX_BASE_JSON_BYTES) throw new Error('JSON 基础数据超出内存安全上限');
        baseParts.push(escapedKey);
        await reader.copyJsonValueRaw(baseParts, baseState, MAX_BASE_JSON_BYTES);
        hasBaseField = true;
      }

      const sep = await reader.skipWs();
      if (sep === 44) {
        await reader.nextByte();
        continue;
      }
      if (sep === 125) {
        await reader.nextByte();
        break;
      }
      throw new Error(`JSON 顶层期待 ',' 或 '}'，实际 byte=${sep}`);
    }

    baseParts.push(new Uint8Array([125]));
    const baseJson = UTF8_DECODER.decode(concatUint8Arrays(baseParts));
    const raw = JSON.parse(baseJson) as unknown;
    onProgress?.({ bytesRead: file.size, totalBytes: file.size, assetCount });

    return {
      raw,
      baseJson,
      fileName,
      assetCount,
      totalBytes: totalAssetBytes,
      rejected,
      commit: async (modId: string) => {
        if (committed) return;
        committed = true;
        if (stagedPaths.length === 0) return;
        const blobs = await listModAssetBlobs(stagingKey);
        for (const item of blobs) {
          await saveModAssetBlob(modId, item.relPath, item.buffer, item.mimeType);
          await deleteModAssetBlob(stagingKey, item.relPath);
        }
        discarded = true;
        clearAssetBlobUrlCache();
      },
      discard: cleanupStaging,
    };
  } catch (err) {
    await cleanupStaging();
    throw err;
  }
}

/**
 * Tauri desktop native streaming importer: opens the native file dialog and streams + decodes
 * embedded `bundledAssets` directly in Rust to `app_data_dir/mod-assets/`.
 */
export async function pickAndPreparePortableModOnTauri(
  onProgress?: (p: PortableImportProgress) => void
): Promise<TauriPickImportResult> {
  if (!isTauriRuntime()) {
    throw new Error('当前环境不支持桌面端原生流式导入');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const { listen } = await import('@tauri-apps/api/event');

  const pickedPath = await invoke<string | null>('pick_import_mod_file');
  if (!pickedPath) return { cancelled: true };

  const fileName = pickedPath.split(/[\\/]/).pop() || pickedPath;
  const unlisten = await listen<PortableImportProgress>('mod-import-progress', (ev) => {
    if (ev.payload) onProgress?.(ev.payload);
  });

  try {
    const resp = await invoke<{
      baseJson: string;
      stagingId: string;
      assetCount: number;
      totalBytes: number;
      rejected: string[];
    }>('import_portable_mod_file', { filePath: pickedPath });

    let raw: unknown;
    let baseJson = resp.baseJson;
    try {
      const parsed = JSON.parse(resp.baseJson) as unknown;
      if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed as { __jyx3ProjectFiles?: unknown }).__jyx3ProjectFiles === true
      ) {
        const env = parsed as { files?: Record<string, string>; assetPaths?: string[] };
        const assembled = deserializeProjectFilesToMod(env.files ?? {});
        if (!assembled.ok) {
          throw new Error(t('压缩包内多文件 MOD 工程解析失败：{error}', { error: assembled.error }));
        }
        const assetPaths = Array.isArray(env.assetPaths) ? env.assetPaths : [];
        const merged = {
          ...assembled.mod,
          assets: mergeDiscoveredModelAssets(
            assembled.mod.assets,
            assetPaths.map((p) => ({ path: p })),
            assembled.mod.ignoredAssetPaths
          ),
        };
        raw = merged;
        baseJson = JSON.stringify(merged);
      } else {
        raw = parsed;
      }
    } catch (err) {
      await invoke<void>('discard_imported_mod_assets', { stagingId: resp.stagingId }).catch(
        () => undefined
      );
      throw err;
    }

    let settled = false;
    return {
      cancelled: false,
      raw,
      baseJson,
      fileName,
      assetCount: resp.assetCount,
      totalBytes: resp.totalBytes,
      rejected: resp.rejected,
      commit: async (modId: string, targetProjectPath?: string) => {
        if (settled) return;
        settled = true;
        await invoke<number>('commit_imported_mod_assets', {
          stagingId: resp.stagingId,
          modId,
          targetProjectPath: targetProjectPath ?? null,
        });
        invalidateTauriStagedAssetsCache(modId);
        clearAssetBlobUrlCache();
      },
      discard: async () => {
        if (settled) return;
        settled = true;
        await invoke<void>('discard_imported_mod_assets', {
          stagingId: resp.stagingId,
        }).catch(() => undefined);
      },
    };
  } finally {
    unlisten();
  }
}
