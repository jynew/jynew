import { describe, expect, it } from 'vitest';
import { joinModAssetPath, readGlbExternalUris } from '../core/AssetCache';

function makeGlb(json: unknown): ArrayBuffer {
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const jsonBytes = new TextEncoder().encode(text);
  const buf = new ArrayBuffer(20 + jsonBytes.byteLength);
  const view = new DataView(buf);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, buf.byteLength, true);
  view.setUint32(12, jsonBytes.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buf, 20).set(jsonBytes);
  return buf;
}

describe('GLB external URIs (MOD scenes served from blob URLs)', () => {
  it('lists only relative image / buffer URIs', () => {
    const buf = makeGlb({
      asset: { version: '2.0' },
      images: [
        { uri: 'tex/a.webp' },
        { uri: '../shared/b.png' },
        { uri: 'data:image/png;base64,AAAA' },
        { uri: 'https://example.com/c.png' },
        { uri: '/assets/d.png' },
        { bufferView: 0, mimeType: 'image/png' },
        { uri: 'tex/a.webp' },
      ],
      buffers: [{ byteLength: 4 }, { uri: 'scene.bin', byteLength: 4 }],
    });
    expect(readGlbExternalUris(buf)).toEqual(['tex/a.webp', '../shared/b.png', 'scene.bin']);
  });

  it('ignores non-GLB data', () => {
    expect(readGlbExternalUris(new ArrayBuffer(8))).toEqual([]);
    expect(readGlbExternalUris(new TextEncoder().encode('{"asset":{}}xxxxxxxxxx').buffer)).toEqual([]);
  });

  it('joins URIs against the GLB MOD path', () => {
    expect(joinModAssetPath('assets/scenes/70_xiaoxiamiju.glb', 'tex/a.webp')).toBe('assets/scenes/tex/a.webp');
    expect(joinModAssetPath('assets/scenes/x.glb', '../shared/tex/b.webp')).toBe('assets/shared/tex/b.webp');
    expect(joinModAssetPath('assets/models/x.glb?rev=2', './c%20d.png')).toBe('assets/models/c d.png');
  });
});
