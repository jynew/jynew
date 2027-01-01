import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import type { ModPackage } from '../schema/modSchema';
import type { ModCatalogEntry } from '../store/modSourceSchema';
import {
  normalizeModAssetPath,
  planGltfDependencies,
  planModAssets,
  remoteAssetLocalPath,
  rewriteGltfUris,
} from '../store/modAssetPlan';
import {
  createMemoryModInstallStorage,
  installOrUpdateMod,
  ModNotInstalledOfflineError,
  resolveEntryAssetBase,
} from '../store/modInstaller';
import {
  clearRemoteModAssetRoute,
  resetRemoteModAssetRoutesForTests,
  resolveRemoteModAsset,
  setInstalledModAssetRoute,
  setStreamModAssetRoute,
} from '../../assets/remoteModAssets';
import {
  canChooseModLoadMode,
  isDownloadableSourceKind,
  readModLoadMode,
  writeModLoadMode,
} from '../../platform/modLoadMode';

const BASE = 'https://cdn.example.com/mods/feihu/';

function sampleMod(): ModPackage {
  const mod = createBlankMod();
  mod.meta.id = 'feihu';
  mod.meta.name = '飞狐外传';
  mod.meta.version = '1.0.0';
  mod.characters[0] = {
    ...mod.characters[0],
    portraitId: 'assets/portraits/hero.png',
    gltfUrl: 'models/hero.glb',
  };
  mod.assets = [
    { id: 'a1', name: 'tree', path: 'assets/models/tree.gltf', category: 'prop', format: 'gltf' },
  ];
  return mod;
}

function entryFor(mod: ModPackage, overrides: Partial<ModCatalogEntry> = {}): ModCatalogEntry {
  return {
    id: mod.meta.id,
    name: mod.meta.name,
    subtitle: '',
    description: '',
    version: mod.meta.version,
    author: 'a',
    category: 'community',
    tags: [],
    packageUrl: `${BASE}mod.jyx3mod.json`,
    ...overrides,
  };
}

/** A tiny HTTP server: path → body; honours If-None-Match with per-file ETags. */
function fakeServer(files: Record<string, string>) {
  const calls: string[] = [];
  let online = true;
  const etag = (body: string) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < body.length; i++) h = Math.imul(h ^ body.charCodeAt(i), 0x01000193);
    return `"${(h >>> 0).toString(16)}"`;
  };
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (!online) throw new TypeError('Failed to fetch');
    const body = files[url];
    if (body === undefined) return new Response('nope', { status: 404 });
    const tag = etag(body);
    const ifNone = new Headers(init?.headers).get('If-None-Match');
    if (ifNone === tag) return new Response(null, { status: 304, headers: { ETag: tag } });
    return new Response(body, { status: 200, headers: { ETag: tag } });
  }) as typeof fetch;
  return {
    fetchFn,
    calls,
    files,
    setOnline: (v: boolean) => {
      online = v;
    },
  };
}

function serverFor(mod: ModPackage) {
  return fakeServer({
    [`${BASE}mod.jyx3mod.json`]: JSON.stringify(mod),
    [`${BASE}assets/portraits/hero.png`]: 'PNG-hero',
    [`${BASE}models/hero.glb`]: 'GLB-hero',
    [`${BASE}assets/models/tree.gltf`]: JSON.stringify({
      buffers: [{ uri: 'tree.bin' }],
      images: [{ uri: 'tex/bark.png' }, { uri: 'data:image/png;base64,AA==' }],
    }),
    [`${BASE}assets/models/tree.bin`]: 'BIN',
    [`${BASE}assets/models/tex/bark.png`]: 'PNG-bark',
  });
}

describe('MOD asset plan', () => {
  it('normalizes only MOD-relative assets/ paths', () => {
    expect(normalizeModAssetPath('./assets\\a\\b.png')).toBe('assets/a/b.png');
    expect(normalizeModAssetPath('assets/a.png?x=1')).toBe('assets/a.png');
    expect(normalizeModAssetPath('/assets/jyx2/head/1.png')).toBeNull();
    expect(normalizeModAssetPath('assets/../secret')).toBeNull();
    expect(normalizeModAssetPath('https://x/assets/a.png')).toBeNull();
  });

  it('finds assets/ paths, URL fields and absolute asset URLs, but not bundled root paths', () => {
    const pkg = {
      a: 'assets/x.png',
      nested: [{ gltfUrl: 'models/m.glb' }, { sceneMetaUrl: 'https://other.example/s.json' }],
      portrait: 'https://img.example/p.webp',
      page: 'https://example.com/readme',
      builtin: '/assets/jyx2/head/1.png',
      dup: 'assets/x.png',
      text: 'hello',
    };
    const plan = planModAssets(pkg, BASE, ['assets/extra/loot.png']);
    const urls = plan.assets.map((a) => a.url).sort();
    expect(urls).toEqual(
      [
        `${BASE}assets/x.png`,
        `${BASE}models/m.glb`,
        'https://other.example/s.json',
        'https://img.example/p.webp',
        `${BASE}assets/extra/loot.png`,
      ].sort()
    );
    const local = plan.localize(pkg);
    expect(local.a).toBe('assets/x.png');
    expect(local.nested[0].gltfUrl).toBe(remoteAssetLocalPath(`${BASE}models/m.glb`));
    expect(local.portrait.startsWith('assets/_remote/')).toBe(true);
    expect(local.page).toBe('https://example.com/readme');
    expect(local.builtin).toBe('/assets/jyx2/head/1.png');
    expect(pkg.portrait).toBe('https://img.example/p.webp');
  });

  it('plans and rewrites external gltf dependencies', () => {
    const gltf = JSON.stringify({ buffers: [{ uri: 'a.bin' }], images: [{ uri: 'data:x' }, { uri: 'https://t.example/i.png' }] });
    const deps = planGltfDependencies(gltf, `${BASE}assets/m/a.gltf`, 'assets/m/a.gltf');
    expect(deps).toEqual([
      { url: `${BASE}assets/m/a.bin`, localPath: 'assets/m/a.bin' },
      { url: 'https://t.example/i.png', localPath: remoteAssetLocalPath('https://t.example/i.png') },
    ]);
    const out = JSON.parse(rewriteGltfUris(gltf, (u) => (u === 'a.bin' ? 'blob:1' : undefined)));
    expect(out.buffers[0].uri).toBe('blob:1');
    expect(out.images[0].uri).toBe('data:x');
  });

  it('uses assetBaseUrl, then the package folder, then the catalog folder as asset base', () => {
    const mod = sampleMod();
    expect(resolveEntryAssetBase(entryFor(mod, { assetBaseUrl: 'https://a.example/x' }))).toBe('https://a.example/x/');
    expect(resolveEntryAssetBase(entryFor(mod))).toBe(BASE);
    expect(
      resolveEntryAssetBase(entryFor(mod, { packageUrl: undefined }), 'https://src.example/c/catalog.json')
    ).toBe('https://src.example/c/');
  });
});

describe('full-mode MOD download', () => {
  it('downloads the package and every file, including gltf dependencies, and localizes the package', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    const storage = createMemoryModInstallStorage();
    const progress: string[] = [];
    const res = await installOrUpdateMod({
      sourceId: 'src1',
      entry: entryFor(mod),
      storage,
      fetchFn: server.fetchFn,
      onProgress: (p) => progress.push(p.phase),
    });
    expect(res.status).toBe('installed');
    const paths = res.record.files.map((f) => f.path).sort();
    expect(paths).toEqual(
      [
        'assets/models/tex/bark.png',
        'assets/models/tree.bin',
        'assets/models/tree.gltf',
        'assets/portraits/hero.png',
        remoteAssetLocalPath(`${BASE}models/hero.glb`),
      ].sort()
    );
    expect(res.record.package.characters[0].gltfUrl).toBe(remoteAssetLocalPath(`${BASE}models/hero.glb`));
    expect(res.record.package.characters[0].portraitId).toBe('assets/portraits/hero.png');
    expect(res.record.totalBytes).toBeGreaterThan(0);
    expect(progress[0]).toBe('checking');
    expect(progress.at(-1)).toBe('saving');
    const blob = await storage.getFile(res.record.installKey, res.record.generation, 'assets/portraits/hero.png');
    expect(await blob?.text()).toBe('PNG-hero');
  });

  it('skips the download when the package has not changed', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    const storage = createMemoryModInstallStorage();
    await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });
    server.calls.length = 0;
    const again = await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });
    expect(again.status).toBe('up-to-date');
    expect(server.calls).toEqual([`${BASE}mod.jyx3mod.json`]);
  });

  it('updates only changed files and drops the previous copy', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    const storage = createMemoryModInstallStorage();
    const first = await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });

    const v2 = sampleMod();
    v2.meta.version = '1.1.0';
    server.files[`${BASE}mod.jyx3mod.json`] = JSON.stringify(v2);
    server.files[`${BASE}assets/portraits/hero.png`] = 'PNG-hero-v2';
    const res = await installOrUpdateMod({
      sourceId: 's',
      entry: entryFor(v2),
      storage,
      fetchFn: server.fetchFn,
    });
    expect(res.status).toBe('updated');
    expect(res.record.version).toBe('1.1.0');
    expect(res.record.generation).toBe(first.record.generation + 1);
    const hero = await storage.getFile('s::feihu', res.record.generation, 'assets/portraits/hero.png');
    expect(await hero?.text()).toBe('PNG-hero-v2');
    const bin = await storage.getFile('s::feihu', res.record.generation, 'assets/models/tree.bin');
    expect(await bin?.text()).toBe('BIN');
    expect(storage.fileKeys().every((k) => k.split('\n')[1] === String(res.record.generation))).toBe(true);
  });

  it('runs the local copy when offline, and explains when there is none', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    const storage = createMemoryModInstallStorage();
    server.setOnline(false);
    await expect(
      installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn })
    ).rejects.toBeInstanceOf(ModNotInstalledOfflineError);

    server.setOnline(true);
    await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });
    server.setOnline(false);
    const res = await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });
    expect(res.status).toBe('offline');
    expect(res.record.version).toBe('1.0.0');
  });

  it('keeps the old copy when an update fails part-way', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    const storage = createMemoryModInstallStorage();
    const first = await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });

    const v2 = sampleMod();
    v2.meta.version = '2.0.0';
    server.files[`${BASE}mod.jyx3mod.json`] = JSON.stringify(v2);
    let n = 0;
    const flaky = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (n++ === 2) throw new TypeError('Failed to fetch');
      return server.fetchFn(input, init);
    }) as typeof fetch;
    const res = await installOrUpdateMod({ sourceId: 's', entry: entryFor(v2), storage, fetchFn: flaky, concurrency: 1 });
    expect(res.status).toBe('offline');
    expect(res.record.generation).toBe(first.record.generation);
    expect((await storage.getRecord('s::feihu'))?.version).toBe('1.0.0');
    expect(storage.fileKeys().every((k) => k.split('\n')[1] === String(first.record.generation))).toBe(true);
  });

  it('records files missing on the server instead of failing', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    delete server.files[`${BASE}assets/models/tex/bark.png`];
    const res = await installOrUpdateMod({
      sourceId: 's',
      entry: entryFor(mod),
      storage: createMemoryModInstallStorage(),
      fetchFn: server.fetchFn,
    });
    expect(res.record.missingFiles).toEqual(['assets/models/tex/bark.png']);
  });

  it('fetches files that were missing once they appear, even if the package is unchanged', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    const bark = server.files[`${BASE}assets/models/tex/bark.png`];
    delete server.files[`${BASE}assets/models/tex/bark.png`];
    const storage = createMemoryModInstallStorage();
    await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });
    server.files[`${BASE}assets/models/tex/bark.png`] = bark;
    const res = await installOrUpdateMod({ sourceId: 's', entry: entryFor(mod), storage, fetchFn: server.fetchFn });
    expect(res.status).toBe('updated');
    expect(res.record.missingFiles).toEqual([]);
    expect(res.record.files.map((f) => f.path)).toContain('assets/models/tex/bark.png');
  });

  it('rejects an invalid package without touching storage', async () => {
    const server = fakeServer({ [`${BASE}mod.jyx3mod.json`]: '{"meta":{}}' });
    const storage = createMemoryModInstallStorage();
    await expect(
      installOrUpdateMod({ sourceId: 's', entry: entryFor(sampleMod()), storage, fetchFn: server.fetchFn })
    ).rejects.toThrow(/校验失败/);
    expect(storage.records.size).toBe(0);
  });

  it('installs a package embedded in the catalog', async () => {
    const mod = sampleMod();
    const server = serverFor(mod);
    const res = await installOrUpdateMod({
      sourceId: 's',
      entry: entryFor(mod, { packageUrl: undefined, inlinePackage: mod, assetBaseUrl: BASE }),
      storage: createMemoryModInstallStorage(),
      fetchFn: server.fetchFn,
    });
    expect(res.status).toBe('installed');
    expect(server.calls).not.toContain(`${BASE}mod.jyx3mod.json`);
  });
});

describe('remote MOD asset routes', () => {
  afterEach(() => resetRemoteModAssetRoutesForTests());

  it('resolves assets/ paths to the stream base or to local blob URLs', () => {
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    setStreamModAssetRoute('m1', BASE);
    expect(resolveRemoteModAsset('m1', 'assets/a.png')).toBe(`${BASE}assets/a.png`);
    expect(resolveRemoteModAsset('m1', '/assets/jyx2/x.png')).toBeUndefined();
    expect(resolveRemoteModAsset('other', 'assets/a.png')).toBeUndefined();

    setInstalledModAssetRoute('m1', 'k#1', new Map([['assets/a.png', 'blob:a']]));
    expect(resolveRemoteModAsset('m1', './assets/a.png')).toBe('blob:a');
    expect(resolveRemoteModAsset('m1', 'assets/missing.png')).toBeUndefined();
    clearRemoteModAssetRoute('m1');
    expect(resolveRemoteModAsset('m1', 'assets/a.png')).toBeUndefined();
  });

  it('keeps blob URLs of only one downloaded MOD alive', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    setInstalledModAssetRoute('m1', 'k1', new Map([['assets/a.png', 'blob:a']]));
    setInstalledModAssetRoute('m2', 'k2', new Map([['assets/b.png', 'blob:b']]));
    expect(revoke).toHaveBeenCalledWith('blob:a');
    expect(resolveRemoteModAsset('m1', 'assets/a.png')).toBeUndefined();
    expect(resolveRemoteModAsset('m2', 'assets/b.png')).toBe('blob:b');
  });
});

describe('MOD load mode', () => {
  function memoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k) => map.get(k) ?? null,
      key: (i) => [...map.keys()][i] ?? null,
      removeItem: (k) => void map.delete(k),
      setItem: (k, v) => void map.set(k, String(v)),
    };
  }
  beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('defaults to full download on the web and remembers the choice', () => {
    expect(canChooseModLoadMode()).toBe(true);
    expect(readModLoadMode()).toBe('full');
    writeModLoadMode('stream');
    expect(readModLoadMode()).toBe('stream');
    writeModLoadMode('full');
    expect(readModLoadMode()).toBe('full');
  });

  it('is always full download in packaged apps', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    expect(canChooseModLoadMode()).toBe(false);
    expect(writeModLoadMode('stream')).toBe('full');
    expect(readModLoadMode()).toBe('full');
  });

  it('downloads only MODs from online sources', () => {
    expect(isDownloadableSourceKind('remote')).toBe(true);
    expect(isDownloadableSourceKind('inline-json')).toBe(true);
    for (const k of ['builtin', 'local', 'local-dir', 'steam-workshop'] as const) {
      expect(isDownloadableSourceKind(k)).toBe(false);
    }
  });
});
