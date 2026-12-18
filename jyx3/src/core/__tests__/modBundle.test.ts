import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import {
  base64ToBytes,
  bytesToBase64,
  collectModAssetPaths,
  decodeAssetDataUrl,
  encodeAssetDataUrl,
  hasBundledAssets,
  splitBundledAssets,
} from '../mod/modBundle';
import { serializeModToProjectFiles } from '../mod/modProjectFormat';
import { validateMod } from '../mod/validateMod';

describe('self-contained MOD bundles', () => {
  it('round-trips arbitrary bytes through base64 for every length remainder', () => {
    for (const len of [0, 1, 2, 3, 4, 5, 255, 1000]) {
      const bytes = new Uint8Array(len).map((_, i) => (i * 37 + 11) & 0xff);
      const b64 = bytesToBase64(bytes);
      expect(b64).toBe(Buffer.from(bytes).toString('base64'));
      expect(Array.from(base64ToBytes(b64))).toEqual(Array.from(bytes));
    }
  });

  it('decodes only base64 data URLs', () => {
    const url = encodeAssetDataUrl(new Uint8Array([1, 2, 3]), 'image/png');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    expect(decodeAssetDataUrl(url)).toEqual({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' });
    expect(decodeAssetDataUrl('data:text/plain,hello')).toBeNull();
    expect(decodeAssetDataUrl('https://example.com/a.png')).toBeNull();
  });

  it('collects MOD-local assets from data fields and script literals, not built-in or remote ones', () => {
    const mod = createBlankMod();
    mod.characters[0].portraitId = 'assets/portraits/hero.png';
    mod.characters[0].gltfUrl = './assets/models/hero.glb';
    mod.scenes[0].sceneGltfUrl = '/assets/jyx2-3d/scenes/jyx2/00_hufeiju.glb';
    mod.items[0].iconId = 'https://cdn.example.com/icon.png';
    mod.scripts = {
      index: "sdk.audio.playClip('assets/audio/ding.wav'); const x = `assets/ui/logo.png`;",
    };
    mod.bundledAssets = { 'assets/ignored.png': 'data:image/png;base64,AA==' };
    expect(collectModAssetPaths(mod)).toEqual([
      'assets/audio/ding.wav',
      'assets/models/hero.glb',
      'assets/portraits/hero.png',
      'assets/ui/logo.png',
    ]);
  });

  it('splits a bundled package into the plain package and safe files only', () => {
    const mod = createBlankMod();
    mod.bundledAssets = {
      'assets/portraits/hero.png': encodeAssetDataUrl(new Uint8Array([9, 8, 7]), 'image/png'),
      'assets/../evil.txt': 'data:text/plain;base64,AA==',
      'scripts/x.ts': 'data:text/plain;base64,AA==',
      'assets/bad.png': 'not-a-data-url',
    };
    expect(hasBundledAssets(mod)).toBe(true);
    const split = splitBundledAssets(mod);
    expect('bundledAssets' in split.mod).toBe(false);
    expect(split.files).toEqual([
      { path: 'assets/portraits/hero.png', bytes: new Uint8Array([9, 8, 7]), mimeType: 'image/png' },
    ]);
    expect(split.rejected.sort()).toEqual(['assets/../evil.txt', 'assets/bad.png', 'scripts/x.ts']);
  });

  it('validates bundled asset entries and never writes them into project files', () => {
    const mod = createBlankMod();
    mod.bundledAssets = { 'assets/icons/a.png': encodeAssetDataUrl(new Uint8Array([1]), 'image/png') };
    expect(validateMod(mod).valid).toBe(true);

    const files = serializeModToProjectFiles(mod);
    expect(Object.values(files).some((content) => content.includes('data:image/png;base64'))).toBe(false);

    const bad = createBlankMod();
    bad.bundledAssets = { '../outside.png': 'data:image/png;base64,AA==', 'assets/x.png': 'hello' };
    const res = validateMod(bad);
    expect(res.valid).toBe(false);
    expect(res.errors.map((e) => e.path).sort()).toEqual([
      'bundledAssets.../outside.png',
      'bundledAssets.assets/x.png',
    ]);
  });
});
