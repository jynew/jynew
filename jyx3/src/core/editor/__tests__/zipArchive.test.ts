import { describe, expect, it } from 'vitest';
import {
  crc32,
  createZipArchive,
  decodeTextBytes,
  isZipBytes,
  readZipArchive,
} from '../zipArchive';

async function deflateRaw(input: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(input as Uint8Array<ArrayBuffer>).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Builds a minimal single-entry DEFLATE (method 8) ZIP buffer simulating OS Explorer / 7-Zip. */
async function buildDeflateZip(fileName: string, content: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(fileName);
  const rawBytes = enc.encode(content);
  const compBytes = await deflateRaw(rawBytes);
  const sum = crc32(rawBytes);

  const localLen = 30 + nameBytes.length + compBytes.length;
  const centralLen = 46 + nameBytes.length;
  const out = new Uint8Array(localLen + centralLen + 22);
  const v = new DataView(out.buffer);

  // Local header
  v.setUint32(0, 0x04034b50, true);
  v.setUint16(4, 20, true);
  v.setUint16(6, 0x0800, true);
  v.setUint16(8, 8, true); // DEFLATE
  v.setUint32(14, sum, true);
  v.setUint32(18, compBytes.length, true);
  v.setUint32(22, rawBytes.length, true);
  v.setUint16(26, nameBytes.length, true);
  out.set(nameBytes, 30);
  out.set(compBytes, 30 + nameBytes.length);

  // Central header
  let c = localLen;
  v.setUint32(c, 0x02014b50, true);
  v.setUint16(c + 4, 20, true);
  v.setUint16(c + 6, 20, true);
  v.setUint16(c + 8, 0x0800, true);
  v.setUint16(c + 10, 8, true);
  v.setUint32(c + 16, sum, true);
  v.setUint32(c + 20, compBytes.length, true);
  v.setUint32(c + 24, rawBytes.length, true);
  v.setUint16(c + 28, nameBytes.length, true);
  v.setUint32(c + 42, 0, true);
  out.set(nameBytes, c + 46);

  // EOCD
  const e = localLen + centralLen;
  v.setUint32(e, 0x06054b50, true);
  v.setUint16(e + 8, 1, true);
  v.setUint16(e + 10, 1, true);
  v.setUint32(e + 12, centralLen, true);
  v.setUint32(e + 16, localLen, true);
  return out;
}

describe('zipArchive', () => {
  it('roundtrips STORE ZIP archives with UTF-8 Chinese filenames and nested directories', async () => {
    const zipBytes = createZipArchive([
      { name: 'characters.csv', data: '\uFEFFID (id),姓名 (name)\r\nhero,小虾米' },
      { name: 'custom/肉鸽秘宝.csv', data: 'id,name\r\nrelic_1,寒玉剑穗' },
      { name: '__MACOSX/._characters.csv', data: 'junk' },
    ]);

    expect(isZipBytes(zipBytes)).toBe(true);
    const entries = await readZipArchive(zipBytes);
    expect(entries.map((e) => e.name)).toEqual(['characters.csv', 'custom/肉鸽秘宝.csv']);
    expect(decodeTextBytes(entries[0].data)).toBe('ID (id),姓名 (name)\r\nhero,小虾米');
    expect(decodeTextBytes(entries[1].data)).toBe('id,name\r\nrelic_1,寒玉剑穗');
  });

  it('decompresses DEFLATE (method 8) ZIP archives created by OS / 7-Zip tools', async () => {
    const text = 'ID (id),姓名 (name),攻击 (attack)\r\nhero,令狐冲,99\r\n'.repeat(20);
    const deflatedZip = await buildDeflateZip('export_folder/characters.csv', text);
    const entries = await readZipArchive(deflatedZip);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('export_folder/characters.csv');
    expect(decodeTextBytes(entries[0].data)).toBe(text);
  });

  it('decodes UTF-8 BOM, plain UTF-8, and Chinese Excel GB18030/GBK CSV bytes without mojibake', () => {
    // UTF-8 with BOM
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('武侠,江湖')]);
    expect(decodeTextBytes(utf8Bom)).toBe('武侠,江湖');

    // GBK bytes for "江湖" (0xBD 0xAD 0xBA 0xFE)
    const gbkBytes = new Uint8Array([0x69, 0x64, 0x2c, 0xbd, 0xad, 0xba, 0xfe]);
    expect(decodeTextBytes(gbkBytes)).toBe('id,江湖');
  });
});
