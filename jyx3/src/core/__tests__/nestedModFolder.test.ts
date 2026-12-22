import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readProjectFromDisk,
  resolveWrappedProjectDir,
  scanLocalSourceDirectory,
} from '../../../scripts/localWorkspaceServer';
import { serializeModToProjectFiles } from '../mod/modProjectFormat';
import {
  openLocalProjectFromPath,
  openLocalProjectFromPicker,
  scanLocalDirectorySource,
} from '../../platform/localWorkspace';
import { TEST_MOD } from './fixtures/testModFixture';

const env = vi.hoisted(() => ({ tauri: false, handles: new Map<string, unknown>() }));

vi.mock('../../platform/storage', async (importActual) => ({
  ...(await importActual<typeof import('../../platform/storage')>()),
  isTauriRuntime: () => env.tauri,
  saveDirectoryHandle: async (key: string, h: unknown) => void env.handles.set(key, h),
  getDirectoryHandle: async (key: string) => env.handles.get(key) ?? null,
}));

/** The native commands used for reading, backed by the real file system. */
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'get_default_projects_dir') return os.tmpdir();
    if (cmd === 'list_mod_project_assets') return [];
    if (cmd === 'list_dir_entries') {
      return fs.readdirSync(args.dirPath, { withFileTypes: true }).map((e) => ({
        name: e.name,
        path: path.join(args.dirPath, e.name),
        is_dir: e.isDirectory(),
      }));
    }
    if (cmd === 'read_mod_project_dir') return readProjectFromDisk(args.projectPath).files;
    throw new Error(`unexpected command ${cmd}`);
  },
}));

type Tree = { [name: string]: string | Tree };

const missing = () => Object.assign(new Error('missing'), { name: 'NotFoundError' });

/** Minimal in-memory FileSystemDirectoryHandle. */
function dirHandle(name: string, tree: Tree): Record<string, unknown> {
  const child = (key: string) => {
    const v = tree[key];
    return typeof v === 'string'
      ? { kind: 'file', name: key, getFile: async () => ({ text: async () => v, size: v.length }) }
      : dirHandle(key, v);
  };
  const get = (kind: 'file' | 'directory') => async (key: string) => {
    if (!(key in tree) || (typeof tree[key] === 'string') !== (kind === 'file')) throw missing();
    return child(key);
  };
  return {
    kind: 'directory',
    name,
    getFileHandle: get('file'),
    getDirectoryHandle: get('directory'),
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    async *values() {
      for (const key of Object.keys(tree)) yield child(key);
    },
  };
}

function toTree(files: Record<string, string>): Tree {
  const root: Tree = {};
  for (const [rel, text] of Object.entries(files)) {
    const parts = rel.split('/');
    const file = parts.pop()!;
    let cur = root;
    for (const p of parts) cur = (cur[p] ??= {}) as Tree;
    cur[file] = text;
  }
  return root;
}

function projectFiles(id: string): Record<string, string> {
  const mod = structuredClone(TEST_MOD);
  mod.meta.id = id;
  return serializeModToProjectFiles(mod);
}

const sourceConfig = (extra: { fsHandleKey?: string; localPath?: string }) => ({
  id: 'src',
  name: 'src',
  kind: 'local-dir' as const,
  enabled: true,
  addedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});

describe('MOD folder nested by zip extraction (<id>/<id>/)', () => {
  let tmp = '';
  const write = (rel: string, files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      const p = path.join(tmp, rel, f);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
    }
  };
  const pick = (h: unknown) => vi.stubGlobal('window', { showDirectoryPicker: async () => h });

  beforeEach(() => {
    env.tauri = false;
    env.handles.clear();
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-nested-'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('folder picker opens the project and binds the inner folder', async () => {
    const inner = toTree(projectFiles('mod-a'));
    pick(dirHandle('mod-a', { 'mod-a': inner, __MACOSX: {} }));
    const res = await openLocalProjectFromPicker();
    expect(res.error).toBeUndefined();
    expect(res.mod?.meta.id).toBe('mod-a');
    const binding = res.binding as { handleKey: string };
    const saved = env.handles.get(binding.handleKey) as FileSystemDirectoryHandle;
    // Saves and assets must go next to the manifest, not into the wrapper folder.
    await expect(saved.getFileHandle('mod.manifest.json')).resolves.toBeTruthy();
  });

  it('folder picker does not guess between several projects', async () => {
    pick(
      dirHandle('Mods', { a: toTree(projectFiles('mod-a')), b: toTree(projectFiles('mod-b')) })
    );
    expect((await openLocalProjectFromPicker()).ok).toBe(false);
  });

  it('granted-folder scan finds nested and plain projects', async () => {
    env.handles.set(
      'k',
      dirHandle('Mods', {
        'mod-a': { 'mod-a': toTree(projectFiles('mod-a')) },
        'mod-b': toTree(projectFiles('mod-b')),
      })
    );
    const res = await scanLocalDirectorySource(sourceConfig({ fsHandleKey: 'k' }));
    expect(res.mods.map((m) => [m.id, m.fsRelativePath])).toEqual([
      ['mod-a', 'mod-a/mod-a'],
      ['mod-b', 'mod-b'],
    ]);
  });

  it('desktop path open and scan find the nested project', async () => {
    env.tauri = true;
    write('Mods/mod-a/mod-a', projectFiles('mod-a'));
    const inner = path.join(tmp, 'Mods/mod-a/mod-a');
    const opened = await openLocalProjectFromPath(path.join(tmp, 'Mods/mod-a'), {
      recordRecent: false,
    });
    expect(opened.mod?.meta.id).toBe('mod-a');
    expect(opened.binding).toMatchObject({ projectPath: inner, format: 'directory' });
    const scan = await scanLocalDirectorySource(sourceConfig({ localPath: path.join(tmp, 'Mods') }));
    expect(scan.mods.map((m) => m.projectPath)).toEqual([inner]);
  });

  it('dev bridge resolves and scans the nested project', () => {
    write('Mods/mod-a/mod-a', projectFiles('mod-a'));
    const inner = path.join(tmp, 'Mods/mod-a/mod-a');
    expect(resolveWrappedProjectDir(path.join(tmp, 'Mods/mod-a'))).toBe(inner);
    expect(resolveWrappedProjectDir(inner)).toBe(inner);
    expect(scanLocalSourceDirectory(path.join(tmp, 'Mods')).mods[0]?.projectPath).toBe(inner);
  });

  it('reports why the only MOD in a folder cannot be read', async () => {
    const files = { ...projectFiles('mod-a'), 'data/characters.json': '[{"id":"x","sex":[]}]' };
    env.handles.set('k', dirHandle('Mods', { 'mod-a': toTree(files) }));
    const viaHandle = await scanLocalDirectorySource(sourceConfig({ fsHandleKey: 'k' }));
    env.tauri = true;
    write('Mods/mod-a', files);
    const viaDisk = await scanLocalDirectorySource(
      sourceConfig({ localPath: path.join(tmp, 'Mods') })
    );
    for (const res of [viaHandle, viaDisk]) {
      expect(res.ok).toBe(false);
      expect(res.error).toContain('mod-a');
      expect(res.error).toContain('data/characters.json');
    }
  });
});
