import { describe, expect, it } from 'vitest';
import {
  OFFLINE_COPY_CACHE,
  deleteOfflineCopy,
  installOfflineCopy,
  listOfflineCopies,
  readOfflineCopies,
  offlineManifestUrlForPackage,
  parseOfflineManifest,
  type OfflineCopyDeps,
  type OfflineCopyManifest,
} from '../store/offlineCopy';
import { ModNotInstalledOfflineError } from '../store/modInstaller';

const SITE = 'https://example.test/jynew/';

const keyOf = (req: RequestInfo | URL) =>
  typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;

class FakeCache {
  entries = new Map<string, { body: ArrayBuffer; headers: Headers; status: number }>();
  async match(req: RequestInfo | URL) {
    const e = this.entries.get(keyOf(req));
    return e ? new Response(e.body.slice(0), { status: e.status, headers: e.headers }) : undefined;
  }
  async put(req: RequestInfo | URL, res: Response) {
    this.entries.set(keyOf(req), {
      body: await res.arrayBuffer(),
      headers: new Headers(res.headers),
      status: res.status,
    });
  }
  async delete(req: RequestInfo | URL) {
    return this.entries.delete(keyOf(req));
  }
  async keys() {
    return [...this.entries.keys()].map((u) => new Request(u));
  }
}

class FakeCaches {
  stores = new Map<string, FakeCache>();
  async open(name: string) {
    let c = this.stores.get(name);
    if (!c) {
      c = new FakeCache();
      this.stores.set(name, c);
    }
    return c;
  }
  async has(name: string) {
    return this.stores.has(name);
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
}

/** A website: file bodies by site-relative path, plus manifests built from them. */
function createSite() {
  const files = new Map<string, string>();
  const manifests = new Map<string, string[]>();
  let buildId = 'b1';
  const state = { offline: false, failing: new Set<string>(), requests: [] as string[] };
  const hash = (s: string) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(16, '0');
  };
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = new URL(keyOf(input));
    state.requests.push(url.pathname + url.search);
    if (state.offline) throw new TypeError('Failed to fetch');
    const rel = url.pathname.slice(new URL(SITE).pathname.length);
    const m = /^mods\/(.+)\.assets\.json$/.exec(rel);
    if (m) {
      const list = manifests.get(m[1]);
      if (!list) return new Response('not found', { status: 404 });
      const body: OfflineCopyManifest = {
        schema: 1,
        key: m[1],
        buildId,
        totalBytes: 0,
        files: list.map((p) => [p, files.get(p)!.length, hash(files.get(p)!)]),
      };
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }
    if (state.failing.has(rel)) return new Response('boom', { status: 500 });
    const body = files.get(rel);
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(body, { headers: { 'content-type': 'text/plain' } });
  }) as typeof fetch;
  return {
    files,
    manifests,
    state,
    setBuild: (id: string) => (buildId = id),
    fileRequests: () => state.requests.filter((r) => !r.includes('.assets.json')),
    fetch: fetchImpl,
  };
}

function setup() {
  const site = createSite();
  site.files.set('index.html', '<html>');
  site.files.set('assets/index-abc.js', 'app');
  site.files.set('mods/sample.json', '{"meta":{}}');
  site.files.set('assets/jyx2/sfx/hit.mp3', 'hit');
  site.files.set('assets/jyx2/sample-head/1.png', 'face');
  site.files.set('mods/jyx2.json', '{"meta":{}}');
  site.files.set('assets/jyx2-3d/scenes/jyx2/1.glb', 'scene');
  site.manifests.set('sample', ['index.html', 'assets/index-abc.js', 'mods/sample.json', 'assets/jyx2/sfx/hit.mp3', 'assets/jyx2/sample-head/1.png']);
  site.manifests.set('jyx2', ['index.html', 'assets/index-abc.js', 'mods/jyx2.json', 'assets/jyx2/sfx/hit.mp3', 'assets/jyx2-3d/scenes/jyx2/1.glb']);
  const caches = new FakeCaches();
  const deps: OfflineCopyDeps = { caches: caches as unknown as CacheStorage, fetch: site.fetch };
  const install = (key: string) =>
    installOfflineCopy({ manifestUrl: `${SITE}mods/${key}.assets.json`, name: key, deps });
  const cached = async (rel: string) => {
    const r = await (await caches.open(OFFLINE_COPY_CACHE)).match(`${SITE}${rel}`);
    return r ? r.text() : undefined;
  };
  return { site, caches, deps, install, cached };
}

describe('web offline copies', () => {
  it('maps a built-in package to its manifest', () => {
    expect(offlineManifestUrlForPackage(`${SITE}mods/sample.json?x=1`)).toBe(`${SITE}mods/sample.assets.json`);
    expect(offlineManifestUrlForPackage(`${SITE}mods/sample.assets.json`)).toBeNull();
    expect(offlineManifestUrlForPackage(`${SITE}mods/sample.zip`)).toBeNull();
  });

  it('rejects manifests with paths outside the site', () => {
    const bad = { schema: 1, key: 'x', buildId: 'b', totalBytes: 0, files: [['../secret', 1, 'h']] };
    expect(() => parseOfflineManifest(bad)).toThrow();
    expect(() => parseOfflineManifest({ ...bad, files: [['/abs', 1, 'h']] })).toThrow();
    expect(() => parseOfflineManifest({ ...bad, schema: 2, files: [] })).toThrow();
  });

  it('downloads every listed file over the network, then reports up to date', async () => {
    const { site, install, cached, deps } = setup();
    const progress: string[] = [];
    const first = await installOfflineCopy({
      manifestUrl: `${SITE}mods/sample.assets.json`,
      name: 'sample',
      deps,
      onProgress: (p) => progress.push(`${p.phase}:${p.done}/${p.total}`),
    });
    expect(first.status).toBe('installed');
    expect(progress[0]).toBe('checking:0/0');
    expect(progress).toContain('assets:5/5');
    expect(progress.at(-1)).toBe('saving:5/5');
    expect(await cached('assets/jyx2/sample-head/1.png')).toBe('face');
    expect(await cached('index.html')).toBe('<html>');
    expect(site.state.requests.every((r) => r.includes('jyx3-net=1'))).toBe(true);
    if (first.status === 'installed') expect(first.summary.fileCount).toBe(5);

    site.state.requests.length = 0;
    expect((await install('sample')).status).toBe('up-to-date');
    expect(site.fileRequests()).toEqual([]);
    expect((await listOfflineCopies(deps)).map((c) => c.key)).toEqual(['sample']);
  });

  it('reuses a filtered copy and backfills only the editor chunk when switching from mobile to desktop', async () => {
    const { site, cached, deps } = setup();
    const chunk = 'assets/editor.js';
    site.files.set(chunk, 'studio');
    site.manifests.get('sample')!.push(chunk);
    const sync = (desktop: boolean) => installOfflineCopy({
      manifestUrl: `${SITE}mods/sample.assets.json`,
      name: 'sample',
      deps,
      filterKey: desktop ? 'desktop' : 'mobile',
      skipFile: (path) => !desktop && path === chunk,
    });
    expect((await sync(false)).status).toBe('installed');
    expect(await cached(chunk)).toBeUndefined();
    site.state.requests.length = 0;
    expect((await sync(false)).status).toBe('up-to-date');
    expect(site.fileRequests()).toHaveLength(0);
    expect((await sync(true)).status).toBe('updated');
    expect(site.fileRequests().map((url) => url.split('?')[0])).toEqual([`/jynew/${chunk}`]);
    expect(await cached(chunk)).toBe('studio');
    expect((await sync(false)).status).toBe('updated');
    expect(await cached(chunk)).toBeUndefined();
    expect(await cached('index.html')).toBe('<html>');
  });

  it('stores shared files once and keeps them while another copy lists them', async () => {
    const { site, install, cached, deps } = setup();
    await install('sample');
    site.state.requests.length = 0;
    await install('jyx2');
    // Only the two files sample does not have.
    expect(site.fileRequests().map((r) => r.split('?')[0]).sort()).toEqual([
      '/jynew/assets/jyx2-3d/scenes/jyx2/1.glb',
      '/jynew/mods/jyx2.json',
    ]);
    const both = await readOfflineCopies(deps);
    const sum = both.copies.reduce((n, c) => n + c.totalBytes, 0);
    // index.html, the app bundle and hit.mp3 are stored once.
    expect(both.storedBytes).toBe(sum - '<html>'.length - 'app'.length - 'hit'.length);
    await deleteOfflineCopy(deps, `${SITE}mods/sample.assets.json`);
    expect(await cached('assets/jyx2/sample-head/1.png')).toBeUndefined();
    expect(await cached('mods/sample.json')).toBeUndefined();
    expect(await cached('assets/jyx2/sfx/hit.mp3')).toBe('hit');
    expect(await cached('index.html')).toBe('<html>');
    expect((await listOfflineCopies(deps)).map((c) => c.key)).toEqual(['jyx2']);
  });

  it('updates only changed files and drops files the new build no longer lists', async () => {
    const { site, install, cached } = setup();
    await install('sample');
    site.setBuild('b2');
    site.files.set('assets/jyx2/sfx/hit.mp3', 'hit-v2');
    site.files.set('assets/index-def.js', 'app-v2');
    site.manifests.set('sample', ['index.html', 'assets/index-def.js', 'mods/sample.json', 'assets/jyx2/sfx/hit.mp3', 'assets/jyx2/sample-head/1.png']);
    site.state.requests.length = 0;
    const res = await install('sample');
    expect(res.status).toBe('updated');
    expect(site.fileRequests().map((r) => r.split('?')[0]).sort()).toEqual([
      '/jynew/assets/index-def.js',
      '/jynew/assets/jyx2/sfx/hit.mp3',
    ]);
    expect(await cached('assets/jyx2/sfx/hit.mp3')).toBe('hit-v2');
    expect(await cached('assets/index-abc.js')).toBeUndefined();
    expect(await cached('assets/index-def.js')).toBe('app-v2');
  });

  it('keeps the old copy whole when an update fails, and resumes from what arrived', async () => {
    const { site, install, cached, caches } = setup();
    await install('sample');
    site.setBuild('b2');
    site.files.set('assets/jyx2/sfx/hit.mp3', 'hit-v2');
    site.files.set('assets/jyx2/sample-head/1.png', 'face-v2');
    site.state.failing.add('assets/jyx2/sample-head/1.png');
    const failed = await install('sample');
    expect(failed.status).toBe('offline');
    if (failed.status === 'offline') expect(failed.error).toContain('HTTP 500');
    expect(await cached('assets/jyx2/sfx/hit.mp3')).toBe('hit');
    expect(await cached('assets/jyx2/sample-head/1.png')).toBe('face');

    site.state.failing.clear();
    site.state.requests.length = 0;
    expect((await install('sample')).status).toBe('updated');
    expect(site.fileRequests().map((r) => r.split('?')[0])).toEqual(['/jynew/assets/jyx2/sample-head/1.png']);
    expect(await cached('assets/jyx2/sfx/hit.mp3')).toBe('hit-v2');
    expect(await cached('assets/jyx2/sample-head/1.png')).toBe('face-v2');
    expect([...caches.stores.keys()]).toEqual([OFFLINE_COPY_CACHE]);
  });

  it('plays the copy offline, and refuses a MOD never downloaded', async () => {
    const { site, install } = setup();
    site.state.offline = true;
    await expect(install('sample')).rejects.toBeInstanceOf(ModNotInstalledOfflineError);
    site.state.offline = false;
    await install('sample');
    site.state.offline = true;
    expect((await install('sample')).status).toBe('offline');
  });

  it('a first download that fails leaves no copy behind', async () => {
    const { site, install, deps } = setup();
    site.state.failing.add('mods/sample.json');
    await expect(install('sample')).rejects.toThrow('HTTP 500');
    expect(await listOfflineCopies(deps)).toEqual([]);
  });

  it('reports a site without manifests as unavailable', async () => {
    const { install } = setup();
    expect(await install('roguelike')).toEqual({ status: 'unavailable' });
  });
});
