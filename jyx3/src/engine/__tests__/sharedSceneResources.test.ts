import * as THREE from 'three';
import type { GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { withBasePath } from '../../platform/basePath';
import { SharedSceneResources } from '../core/SharedSceneResources';

function mockParser(cache: SharedSceneResources, path = withBasePath('/assets/jyx2-3d/scenes/sample/')) {
  const source = new THREE.Texture({ width: 64, height: 64 } as HTMLImageElement);
  const read = vi.fn(async () => new ArrayBuffer(64));
  const decode = vi.fn(async () => source);
  const loader = new THREE.TextureLoader();
  const parser = {
    options: { path },
    json: {
      buffers: [{ uri: '../../shared/mesh/0123456789ab.bin' }, { uri: 'local.bin' }, {}],
      images: [{ uri: '../../shared/tex/0123456789ab.webp' }, { uri: 'texture.webp' }],
    },
    loadBuffer: read,
    loadImageSource: decode,
  } as unknown as GLTFParser;
  cache.bind(parser);
  return { parser, read, decode, loader, source };
}

describe('immutable stock scene buffers and image sources', () => {
  it('deduplicates concurrent reads but isolates per-material UVs, filters and disposal', async () => {
    const cache = new SharedSceneResources(true);
    const a = mockParser(cache), b = mockParser(cache);
    const [mesh1, mesh2] = await Promise.all([a.parser.loadBuffer(0), b.parser.loadBuffer(0)]);
    expect(mesh1).toBe(mesh2);
    expect(b.read).not.toHaveBeenCalled();
    const first = await a.parser.loadImageSource(0, a.loader);
    first.repeat.setScalar(4);
    first.minFilter = THREE.NearestFilter;
    first.dispose();
    const next = await b.parser.loadImageSource(0, b.loader);
    expect(next).not.toBe(first);
    expect(next.image).toBe(first.image);
    expect(next.repeat.x).toBe(1);
    expect(next.minFilter).not.toBe(THREE.NearestFilter);
    expect(b.decode).not.toHaveBeenCalled();
    cache.clear();
    await b.parser.loadBuffer(0);
    await b.parser.loadImageSource(0, b.loader);
    expect(b.decode).toHaveBeenCalledOnce();
    expect(b.read).toHaveBeenCalledOnce();
  });

  it('leaves local paths, embedded buffers and non-hashed URLs with GLTFLoader', async () => {
    const cache = new SharedSceneResources(false);
    const standard = mockParser(cache);
    const local = mockParser(cache, 'assets/custom/');
    for (const [fixture, index] of [[standard, 1], [local, 0]] as const) {
      for (let i = 0; i < 2; i++) {
        await fixture.parser.loadBuffer(index);
        await fixture.parser.loadBuffer(2);
        const t = await fixture.parser.loadImageSource(index, fixture.loader);
        expect(cache.requestFor(t)).toBeUndefined();
      }
      expect(fixture.decode).toHaveBeenCalledTimes(2);
      expect(fixture.read).toHaveBeenCalledTimes(4);
    }
  });

  it('releases oversized sources and retries failures without sharing a missing image', async () => {
    const cache = new SharedSceneResources(true);
    const { parser, read, loader } = mockParser(cache);
    read.mockResolvedValueOnce(new ArrayBuffer(2 * 1024 * 1024));
    await parser.loadBuffer(0);
    await parser.loadBuffer(0);
    expect(read).toHaveBeenCalledTimes(2);
    const texture = await parser.loadImageSource(0, loader);
    const request = cache.requestFor(texture)!;
    texture.source = new THREE.Source(null);
    cache.clear();
    const loaded = new THREE.Texture({ width: 32, height: 32 } as HTMLImageElement);
    const fetch = vi.spyOn(loader, 'loadAsync')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(loaded);
    await expect(cache.restore(texture, request)).rejects.toThrow('offline');
    expect(texture.image).toBeNull();
    await cache.restore(texture, request);
    expect(texture.image).toBe(loaded.image);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][0]).toContain('/shared/tex/0123456789ab.webp');
    expect(cache.requestFor(texture)).toBe(request);
  });
});
