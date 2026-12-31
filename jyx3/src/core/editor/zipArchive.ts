import { t } from '../i18n';
/**
 * Zero-dependency RFC-1952/PKZIP-compatible ZIP archive builder & reader
 * for exporting and importing project configuration tables (CSVs + manifest).
 *
 * - Writing: STORE (method 0) with UTF-8 filename flag (bit 11) and exact IEEE 802.3 CRC-32,
 *   universally readable by Windows Explorer, macOS Archive Utility, 7-Zip, WinRAR, Python, etc.
 * - Reading: Supports both STORE (method 0) and DEFLATE (method 8, via standard DecompressionStream
 *   'deflate-raw') so archives re-zipped by OS tools / 7-Zip import cleanly without extra libraries.
 */

export interface ZipEntryInput {
  /** Forward-slash relative path inside the archive (e.g. `characters.csv`, `custom/relics.csv`). */
  name: string;
  /** UTF-8 string or raw binary bytes. */
  data: string | Uint8Array;
}

export interface ZipEntryOutput {
  name: string;
  data: Uint8Array;
}

export interface LazyZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export interface LazyZipArchive {
  listEntries(): string[];
  getEntryMeta(name: string): LazyZipEntryMeta | undefined;
  readEntry(name: string): Promise<Uint8Array | null>;
}

const textEncoder = new TextEncoder();

// Precompute IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function normalizeZipPath(name: string): string {
  return name.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Decodes raw bytes from an uploaded or unzipped CSV/JSON text file:
 * - Handles UTF-8 BOM, UTF-16 LE/BE BOM
 * - Uses strict UTF-8 first, then gracefully falls back to GB18030/GBK
 *   (covers Chinese Excel's default "CSV (逗号分隔)" ANSI save format!)
 */
export function decodeTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

/**
 * Creates a standard PKZIP archive (STORE method 0, UTF-8 names) from a list of files.
 */
export function createZipArchive(entries: ReadonlyArray<ZipEntryInput>, now = new Date()): Uint8Array {
  const { dosTime, dosDate } = getDosDateTime(now);
  const prepared = entries.map((entry) => {
    const cleanName = normalizeZipPath(entry.name);
    const nameBytes = textEncoder.encode(cleanName);
    const dataBytes = typeof entry.data === 'string' ? textEncoder.encode(entry.data) : entry.data;
    const checksum = crc32(dataBytes);
    return { nameBytes, dataBytes, checksum };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.dataBytes.length;
    centralTotal += 46 + item.nameBytes.length;
  }
  const eocdSize = 22;
  const output = new Uint8Array(localTotal + centralTotal + eocdSize);
  const view = new DataView(output.buffer);

  const offsets: number[] = [];
  let cursor = 0;

  // 1. Local File Headers + File Data
  for (const item of prepared) {
    offsets.push(cursor);
    view.setUint32(cursor, 0x04034b50, true); // Local file header signature
    view.setUint16(cursor + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(cursor + 6, 0x0800, true); // General purpose flag: UTF-8 filename
    view.setUint16(cursor + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(cursor + 10, dosTime, true);
    view.setUint16(cursor + 12, dosDate, true);
    view.setUint32(cursor + 14, item.checksum, true);
    view.setUint32(cursor + 18, item.dataBytes.length, true); // Compressed size
    view.setUint32(cursor + 22, item.dataBytes.length, true); // Uncompressed size
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true); // Extra field length
    cursor += 30;
    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
    output.set(item.dataBytes, cursor);
    cursor += item.dataBytes.length;
  }

  // 2. Central Directory Headers
  const centralOffset = cursor;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    view.setUint32(cursor, 0x02014b50, true); // Central directory signature
    view.setUint16(cursor + 4, 20, true); // Version made by
    view.setUint16(cursor + 6, 20, true); // Version needed to extract
    view.setUint16(cursor + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 10, 0, true); // Compression method: STORE
    view.setUint16(cursor + 12, dosTime, true);
    view.setUint16(cursor + 14, dosDate, true);
    view.setUint32(cursor + 16, item.checksum, true);
    view.setUint32(cursor + 20, item.dataBytes.length, true);
    view.setUint32(cursor + 24, item.dataBytes.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true); // Extra length
    view.setUint16(cursor + 32, 0, true); // File comment length
    view.setUint16(cursor + 34, 0, true); // Disk number start
    view.setUint16(cursor + 36, 0, true); // Internal file attributes
    view.setUint32(cursor + 38, 0, true); // External file attributes
    view.setUint32(cursor + 42, offsets[i], true); // Local header offset
    cursor += 46;
    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
  }

  // 3. End of Central Directory (EOCD)
  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true); // Disk number
  view.setUint16(cursor + 6, 0, true); // Disk with central dir
  view.setUint16(cursor + 8, prepared.length, true); // Entries on disk
  view.setUint16(cursor + 10, prepared.length, true); // Total entries
  view.setUint32(cursor + 12, centralTotal, true); // Central directory size
  view.setUint32(cursor + 16, centralOffset, true); // Central directory offset
  view.setUint16(cursor + 20, 0, true); // ZIP comment length

  return output;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(t('当前运行环境不支持解压 DEFLATE 压缩的 ZIP 条目，请使用未压缩 ZIP 或直接多选 CSV 文件导入'));
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const writePromise = writer
    .write(compressed as Uint8Array<ArrayBuffer>)
    .then(() => writer.close());

  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  let totalLen = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }
  await writePromise;

  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Checks whether raw bytes start with a PKZIP signature.
 */
export function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  );
}

/**
 * Reads all non-directory files from a standard ZIP archive (supports STORE & DEFLATE).
 */
export async function readZipArchive(bytes: Uint8Array): Promise<ZipEntryOutput[]> {
  if (bytes.length < 22) {
    throw new Error(t('ZIP 文件长度无效或已损坏'));
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (EOCD) scanning backwards (max 65557 bytes)
  const minPos = Math.max(0, bytes.length - 65557);
  let eocdPos = -1;
  for (let pos = bytes.length - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      const commentLen = view.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === bytes.length) {
        eocdPos = pos;
        break;
      }
    }
  }
  if (eocdPos < 0) {
    throw new Error(t('未找到合法的 ZIP 中央目录结束标记 (EOCD)'));
  }

  const totalEntries = view.getUint16(eocdPos + 10, true);
  const centralSize = view.getUint32(eocdPos + 12, true);
  const centralOffset = view.getUint32(eocdPos + 16, true);
  if (centralOffset + centralSize > bytes.length) {
    throw new Error(t('ZIP 中央目录偏移越界，文件可能不完整'));
  }

  const results: ZipEntryOutput[] = [];
  let cursor = centralOffset;
  const centralEnd = centralOffset + centralSize;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= centralEnd; idx++) {
    const sig = view.getUint32(cursor, true);
    if (sig !== 0x02014b50) {
      throw new Error(t('ZIP 中央目录第 {val} 项签名无效', { val: idx + 1 }));
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
    const isUtf8 = (flags & 0x0800) !== 0;
    const rawName = isUtf8
      ? new TextDecoder('utf-8').decode(nameBytes)
      : decodeTextBytes(nameBytes);
    const cleanName = normalizeZipPath(rawName);

    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip directories and macOS AppleDouble junk
    if (
      !cleanName ||
      cleanName.endsWith('/') ||
      cleanName.startsWith('__MACOSX/') ||
      cleanName.endsWith('/.DS_Store') ||
      cleanName === '.DS_Store'
    ) {
      continue;
    }

    if (localHeaderOffset + 30 > bytes.length) {
      throw new Error(t('ZIP 条目「{cleanName}」本地头偏移越界', { cleanName }));
    }
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(t('ZIP 条目「{cleanName}」本地头签名无效', { cleanName }));
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) {
      throw new Error(t('ZIP 条目「{cleanName}」数据长度越界', { cleanName }));
    }

    const compressedSlice = bytes.subarray(dataStart, dataEnd);
    let unpacked: Uint8Array;
    if (method === 0) {
      unpacked = new Uint8Array(compressedSlice);
    } else if (method === 8) {
      unpacked = await inflateRawBytes(compressedSlice);
    } else {
      throw new Error(t('ZIP 条目「{cleanName}」使用了暂不支持的压缩方式 ({method})', { cleanName, method }));
    }
    results.push({ name: cleanName, data: unpacked });
  }

  return results;
}

/**
 * Opens a ZIP archive backed by a `Blob` / `File` lazily using `Blob.slice`:
 * reads only the EOCD + Central Directory up front (never loads a 190 MB pack into RAM),
 * and slices + inflates single entries strictly on demand.
 */
export async function openLazyZipBlob(blob: Blob): Promise<LazyZipArchive> {
  if (blob.size < 22) {
    throw new Error(t('ZIP 文件长度无效或已损坏'));
  }
  const tailLen = Math.min(blob.size, 65557);
  const tailStart = blob.size - tailLen;
  const tailBytes = new Uint8Array(await blob.slice(tailStart, blob.size).arrayBuffer());
  const tailView = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength);

  let eocdOffsetInTail = -1;
  for (let pos = tailBytes.length - 22; pos >= 0; pos--) {
    if (tailView.getUint32(pos, true) === 0x06054b50) {
      const commentLen = tailView.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === tailBytes.length) {
        eocdOffsetInTail = pos;
        break;
      }
    }
  }
  if (eocdOffsetInTail < 0) {
    throw new Error(t('未找到合法的 ZIP 中央目录结束标记 (EOCD)'));
  }

  const totalEntries = tailView.getUint16(eocdOffsetInTail + 10, true);
  const centralSize = tailView.getUint32(eocdOffsetInTail + 12, true);
  const centralOffset = tailView.getUint32(eocdOffsetInTail + 16, true);
  if (centralOffset + centralSize > blob.size) {
    throw new Error(t('ZIP 中央目录偏移越界，文件可能不完整'));
  }

  const cdBytes = new Uint8Array(
    await blob.slice(centralOffset, centralOffset + centralSize).arrayBuffer()
  );
  const cdView = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength);
  const entries = new Map<string, LazyZipEntryMeta>();
  const utf8Decoder = new TextDecoder('utf-8');

  let cursor = 0;
  for (let idx = 0; idx < totalEntries && cursor + 46 <= cdBytes.length; idx++) {
    if (cdView.getUint32(cursor, true) !== 0x02014b50) break;
    const method = cdView.getUint16(cursor + 10, true);
    const compressedSize = cdView.getUint32(cursor + 20, true);
    const uncompressedSize = cdView.getUint32(cursor + 24, true);
    const nameLen = cdView.getUint16(cursor + 28, true);
    const extraLen = cdView.getUint16(cursor + 30, true);
    const commentLen = cdView.getUint16(cursor + 32, true);
    const localHeaderOffset = cdView.getUint32(cursor + 42, true);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > cdBytes.length) break;
    const rawName = normalizeZipPath(utf8Decoder.decode(cdBytes.subarray(nameStart, nameEnd)));
    cursor = nameEnd + extraLen + commentLen;
    if (!rawName || rawName.endsWith('/')) continue;
    entries.set(rawName, {
      name: rawName,
      compressionMethod: method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  return {
    listEntries: () => Array.from(entries.keys()),
    getEntryMeta: (name: string) => entries.get(normalizeZipPath(name)),
    async readEntry(name: string): Promise<Uint8Array | null> {
      const meta = entries.get(normalizeZipPath(name));
      if (!meta) return null;
      const hdrBytes = new Uint8Array(
        await blob.slice(meta.localHeaderOffset, meta.localHeaderOffset + 30).arrayBuffer()
      );
      if (hdrBytes.length < 30) return null;
      const hdrView = new DataView(hdrBytes.buffer, hdrBytes.byteOffset, hdrBytes.byteLength);
      if (hdrView.getUint32(0, true) !== 0x04034b50) return null;
      const localNameLen = hdrView.getUint16(26, true);
      const localExtraLen = hdrView.getUint16(28, true);
      const dataStart = meta.localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + meta.compressedSize;
      if (dataEnd > blob.size) return null;
      const payload = new Uint8Array(await blob.slice(dataStart, dataEnd).arrayBuffer());
      if (meta.compressionMethod === 0) return payload;
      if (meta.compressionMethod === 8) return inflateRawBytes(payload);
      throw new Error(t('不支持的 ZIP 压缩算法: {method}', { method: meta.compressionMethod }));
    },
  };
}
