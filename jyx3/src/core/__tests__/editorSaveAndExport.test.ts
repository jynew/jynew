import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBlankMod } from '../../data/blankMod';

const mockAssetMap = new Map<string, { buffer: ArrayBuffer; mimeType: string }>();

vi.mock('../../platform/localWorkspace', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../platform/localWorkspace')>();
  return {
    ...actual,
    readLocalProjectAssetBytes: vi.fn(async (_binding: unknown, modId: string, relPath: string) => {
      return mockAssetMap.get(`${modId}::${relPath}`) ?? null;
    }),
  };
});

import { collectModAssetPaths, stripSourceComments } from '../mod/modBundle';
import { normalizeModAssetPath } from '../store/modAssetPlan';
import { writeFilesToDirHandle } from '../../platform/localWorkspace';
import { downloadPortableMod } from '../../platform/modPortableExport';
import { preparePortableModFromFile } from '../../platform/modPortableImport';
import { downloadBlobFile, saveExportedBlob } from '../../platform/storage';

interface MockFileEntry {
  content: string;
  writableCalls: number;
}

interface MockDirHandle {
  kind: 'directory';
  name: string;
  dirs: Map<string, MockDirHandle>;
  files: Map<string, MockFileEntry>;
  removed: string[];
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<MockDirHandle>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    kind: 'file';
    name: string;
    getFile: () => Promise<{ text: () => Promise<string> }>;
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
  removeEntry: (name: string) => Promise<void>;
  values: () => AsyncGenerator<MockDirHandle | { kind: 'file'; name: string }, void, unknown>;
}

function createMockDirHandle(initial: Record<string, Record<string, string>> = {}): MockDirHandle {
  const dirs = new Map<string, MockDirHandle>();
  const files = new Map<string, MockFileEntry>();
  const removed: string[] = [];

  const ensureSub = (name: string): MockDirHandle => {
    let sub = dirs.get(name);
    if (!sub) {
      sub = createMockDirHandle();
      dirs.set(name, sub);
    }
    return sub;
  };

  for (const [key, value] of Object.entries(initial)) {
    const sub = ensureSub(key);
    for (const [fname, content] of Object.entries(value)) {
      sub.files.set(fname, { content, writableCalls: 0 });
    }
  }

  const handle: MockDirHandle = {
    kind: 'directory',
    name: 'mock-root',
    dirs,
    files,
    removed,
    async getDirectoryHandle(name, opts) {
      const existing = dirs.get(name);
      if (existing) return existing;
      if (opts?.create) return ensureSub(name);
      throw new DOMException('Not found', 'NotFoundError');
    },
    async getFileHandle(name, opts) {
      let entry = files.get(name);
      if (!entry) {
        if (!opts?.create) throw new DOMException('Not found', 'NotFoundError');
        entry = { content: '', writableCalls: 0 };
        files.set(name, entry);
      }
      const ref = entry;
      return {
        kind: 'file',
        name,
        async getFile() {
          return {
            async text() {
              return ref.content;
            },
          };
        },
        async createWritable() {
          ref.writableCalls++;
          let buf = '';
          return {
            async write(data) {
              buf += data;
            },
            async close() {
              ref.content = buf;
            },
          };
        },
      };
    },
    async removeEntry(name) {
      files.delete(name);
      dirs.delete(name);
      removed.push(name);
    },
    async *values() {
      for (const [name, sub] of dirs.entries()) {
        yield { ...sub, kind: 'directory', name };
      }
      for (const [name] of files.entries()) {
        yield { kind: 'file', name };
      }
    },
  };
  return handle;
}

describe('editor save & export fixes (row 145)', () => {
  afterEach(() => {
    mockAssetMap.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('writeFilesToDirHandle skips unchanged files, writes changed ones, and prunes stale managed files', async () => {
    const root = createMockDirHandle({
      scripts: {
        'keep.ts': 'export const a = 1;',
        'stale.ts': 'export const old = 0;',
      },
    });
    root.files.set('mod.manifest.json', { content: '{"v":1}', writableCalls: 0 });

    await writeFilesToDirHandle(
      root as unknown as FileSystemDirectoryHandle,
      {
        'mod.manifest.json': '{"v":2}',
        'scripts/keep.ts': 'export const a = 1;',
        'scripts/new.ts': 'export const b = 2;',
      },
      true
    );

    expect(root.files.get('mod.manifest.json')?.content).toBe('{"v":2}');
    expect(root.files.get('mod.manifest.json')?.writableCalls).toBe(1);
    const scripts = root.dirs.get('scripts')!;
    expect(scripts.files.get('keep.ts')?.writableCalls).toBe(0);
    expect(scripts.files.get('new.ts')?.content).toBe('export const b = 2;');
    expect(scripts.files.has('stale.ts')).toBe(false);
    expect(scripts.removed).toContain('stale.ts');
  });

  it('downloadBlobFile defers URL.revokeObjectURL instead of revoking synchronously', () => {
    vi.useFakeTimers();
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-1');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.fn();
    const appended: unknown[] = [];
    const removed: unknown[] = [];
    const anchor = { href: '', download: '', click };

    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(() => anchor),
      body: {
        appendChild: (el: unknown) => appended.push(el),
        removeChild: (el: unknown) => removed.push(el),
      },
    });

    downloadBlobFile('test.csv', new Blob(['id,name\n1,a'], { type: 'text/csv' }));

    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(appended).toHaveLength(1);
    expect(removed).toHaveLength(1);
    expect(revokeUrl).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000);
    expect(revokeUrl).toHaveBeenCalledWith('blob:mock-1');
  });

  it('saveExportedBlob uses native Tauri save_exported_file and reports cancel/success accurately', async () => {
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    let reply: string | null = 'D:\\exports\\mod.csv';
    vi.stubGlobal('window', {
      __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener: () => undefined,
      },
      __TAURI_INTERNALS__: {
        invoke: async (cmd: string, args: Record<string, unknown>) => {
          calls.push({ cmd, args });
          return reply;
        },
      },
    });

    const okRes = await saveExportedBlob('mod.csv', new Blob(['abc'], { type: 'text/csv' }));
    expect(okRes).toEqual({ saved: true, savedPath: 'D:\\exports\\mod.csv' });
    expect(calls[0]?.cmd).toBe('save_exported_file');
    expect(calls[0]?.args.defaultName).toBe('mod.csv');
    expect(calls[0]?.args.data).toEqual([97, 98, 99]);

    reply = null;
    const cancelRes = await saveExportedBlob('mod.csv', new Blob(['abc'], { type: 'text/csv' }));
    expect(cancelRes).toEqual({ saved: false, cancelled: true });
  });

  it('downloadPortableMod uses direct Rust streaming for disk-path and chunked session streaming for non-disk bindings', async () => {
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    let failAppend = false;

    vi.stubGlobal('window', {
      __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener: () => undefined,
      },
      __TAURI_INTERNALS__: {
        invoke: async (cmd: string, args: Record<string, unknown>) => {
          calls.push({ cmd, args });
          if (cmd === 'pick_export_file_path') return 'D:\\exports\\demo.jyx3mod.json';
          if (cmd === 'export_portable_mod_file') {
            return {
              outputPath: 'D:\\exports\\demo.jyx3mod.json',
              bundledCount: 1,
              totalBytes: 4,
              missing: [],
            };
          }
          if (cmd === 'export_portable_mod_begin') return 'sess_1';
          if (cmd === 'export_portable_mod_append_asset') {
            if (failAppend) throw new Error('disk full');
            return undefined;
          }
          if (cmd === 'export_portable_mod_finish') {
            return {
              outputPath: 'D:\\exports\\demo.jyx3mod.json',
              bundledCount: 1,
              totalBytes: 3,
              missing: args.missing ?? [],
            };
          }
          if (cmd === 'export_portable_mod_abort') return undefined;
          return null;
        },
        transformCallback: () => 1,
        unregisterCallback: () => undefined,
      },
    });

    const mod = createBlankMod();
    mod.meta.id = 'demo_stream';
    mod.jyx2Meta = {
      assetHeadPrefix: 'head',
      moneyItemId: 'silver',
      worldMapSceneId: mod.startSceneId,
      titleMusicId: 'bgm_title',
      defaultRoleName: '主角',
      useJyx2Roller: false,
      ...mod.jyx2Meta,
      titleBgUrl: 'assets/ui/bg.png',
    };

    // 1. disk-path binding uses export_portable_mod_file directly
    const diskRes = await downloadPortableMod(mod, {
      backend: 'disk-path',
      projectPath: 'D:\\mods\\demo_stream',
      modId: 'demo_stream',
      format: 'directory',
    });
    expect(diskRes.savedPath).toBe('D:\\exports\\demo.jyx3mod.json');
    expect(calls.some((c) => c.cmd === 'export_portable_mod_file')).toBe(true);
    expect(calls.some((c) => c.cmd === 'export_portable_mod_begin')).toBe(false);

    // 2. browser-idb binding streams asset-by-asset via begin/append/finish
    calls.length = 0;
    mockAssetMap.set('demo_stream::assets/ui/bg.png', {
      buffer: new Uint8Array([1, 2, 3]).buffer,
      mimeType: 'image/png',
    });
    const idbRes = await downloadPortableMod(mod, {
      backend: 'browser-idb',
      modId: 'demo_stream',
      format: 'storage',
    });
    expect(idbRes.savedPath).toBe('D:\\exports\\demo.jyx3mod.json');
    expect(calls.map((c) => c.cmd)).toContain('export_portable_mod_begin');
    expect(calls.map((c) => c.cmd)).toContain('export_portable_mod_append_asset');
    expect(calls.map((c) => c.cmd)).toContain('export_portable_mod_finish');

    // 3. Failure during append aborts session cleanly
    calls.length = 0;
    failAppend = true;
    await expect(
      downloadPortableMod(mod, {
        backend: 'browser-idb',
        modId: 'demo_stream',
        format: 'storage',
      })
    ).rejects.toThrow('disk full');
    expect(calls.map((c) => c.cmd)).toContain('export_portable_mod_abort');
  });

  it('collectModAssetPaths skips comments, wildcards, and template interpolations while keeping real paths and URLs', () => {
    expect(normalizeModAssetPath('assets/audio/*.wav')).toBeNull();
    expect(normalizeModAssetPath('assets/scenes/Jyx2Battle_${id}.glb')).toBeNull();
    expect(normalizeModAssetPath('assets/audio/gacha_open.wav')).toBe('assets/audio/gacha_open.wav');

    const src = `
      /**
       * References \`assets/audio/*.wav\` inside JSDoc.
       */
      // 'assets/commented/line.png'
      /* "assets/commented/block.png" */
      const url = 'https://example.com/assets/keep';
      const dyn = \`assets/scenes/Jyx2Battle_\${id}.glb\`;
      const real = 'assets/audio/gacha_open.wav';
      const realTpl = \`assets/audio/gacha_deal.wav\`;
    `;
    const cleaned = stripSourceComments(src);
    expect(cleaned).toContain('https://example.com/assets/keep');
    expect(cleaned).not.toContain('assets/commented/line.png');
    expect(cleaned).not.toContain('assets/commented/block.png');
    expect(cleaned).not.toContain('assets/audio/*.wav');

    const luaSrc = `
      -- 'assets/lua/commented.wav'
      --[[ "assets/lua/block.wav" ]]
      local ok = "assets/lua/real.wav"
    `;
    const luaCleaned = stripSourceComments(luaSrc);
    expect(luaCleaned).not.toContain('assets/lua/commented.wav');
    expect(luaCleaned).not.toContain('assets/lua/block.wav');
    expect(luaCleaned).toContain('assets/lua/real.wav');

    const mod = createBlankMod();
    mod.scripts = {
      'events/test': src,
    };
    const collected = collectModAssetPaths(mod);
    expect(collected).toContain('assets/audio/gacha_open.wav');
    expect(collected).toContain('assets/audio/gacha_deal.wav');
    expect(collected).not.toContain('assets/audio/*.wav');
    expect(collected).not.toContain('assets/scenes/Jyx2Battle_${id}.glb');
    expect(collected).not.toContain('assets/commented/line.png');
    expect(collected).not.toContain('assets/commented/block.png');
  });

  it('preparePortableModFromFile splits bundledAssets without file.text() and rejects unsafe paths', async () => {
    const payload = JSON.stringify({
      format: 'jyx3-protected-mod/v1',
      protected: true,
      meta: { id: 'stream_imp', name: 'Stream Import' },
      payload: 'PAYLOAD',
      bundledAssets: {
        'assets/audio/a.wav': 'data:audio/wav;base64,UklGRg==',
        'assets/../evil.txt': 'data:text/plain;base64,ZXZpbA==',
        'assets/audio/bad.wav': 'not-a-data-url',
      },
    });
    const blob = new Blob([payload], { type: 'application/json' });
    const spy = vi.spyOn(blob, 'text');
    const prepared = await preparePortableModFromFile(blob, 'stream_imp.jyx3mod.json');
    expect(spy).not.toHaveBeenCalled();
    const raw = prepared.raw as Record<string, unknown>;
    expect(raw.format).toBe('jyx3-protected-mod/v1');
    expect(raw.protected).toBe(true);
    expect(raw.payload).toBe('PAYLOAD');
    expect(raw.bundledAssets).toBeUndefined();
    expect(prepared.rejected).toContain('assets/../evil.txt');
    expect(prepared.rejected).toContain('assets/audio/bad.wav');
    await prepared.discard();
  });
});
