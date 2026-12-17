import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readWorkspaceStateFromDisk,
  writeWorkspaceStateToDisk,
} from '../../../scripts/localWorkspaceServer';
import { createBlankMod } from '../../data/blankMod';
import {
  deleteLocalProject,
  deleteLocalProjectAsset,
  formatLocalAssetDisplayPath,
  hasLocalDiskFilesForAsset,
  recordRecentLocalProject,
} from '../../platform/localWorkspace';
import {
  addRecentLocalProjectPath,
  listHiddenLocalProjectPaths,
  listRecentLocalProjectPaths,
  saveHiddenLocalProjectPaths,
} from '../../platform/storage';
import { useEditorStore } from '../../store/editorStore';
import {
  deserializeProjectFilesToMod,
  mergeDiscoveredModelAssets,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import { canDeleteStoreMod } from '../store/modSourceSchema';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const localStorageMock = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: localStorageMock },
    configurable: true,
    writable: true,
  });
  return localStorageMock;
}

describe('safe two-mode local deletion (keep files vs delete disk files)', () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test env
      delete globalThis.window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
    globalThis.fetch = originalFetch;
  });

  it('persists hiddenProjectPaths alongside recentProjectPaths in workspace-state.json', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-ws-state-'));
    const stateFile = path.join(tmpDir, 'workspace-state.json');
    try {
      const initial = readWorkspaceStateFromDisk(stateFile);
      expect(initial.hiddenProjectPaths).toEqual([]);

      const written = writeWorkspaceStateToDisk(
        {
          recentProjectPaths: ['D:\\mods\\active_mod'],
          hiddenProjectPaths: ['D:\\jynew\\jyx3\\local-mods\\kept_on_disk'],
        },
        stateFile
      );
      expect(written.hiddenProjectPaths).toEqual(['D:\\jynew\\jyx3\\local-mods\\kept_on_disk']);

      const reread = readWorkspaceStateFromDisk(stateFile);
      expect(reread.recentProjectPaths).toEqual(['D:\\mods\\active_mod']);
      expect(reread.hiddenProjectPaths).toEqual(['D:\\jynew\\jyx3\\local-mods\\kept_on_disk']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('respects ignoredAssetPaths in mergeDiscoveredModelAssets and manifest serialization', () => {
    const merged = mergeDiscoveredModelAssets(
      [
        {
          id: 'asset_a',
          name: 'keep_a',
          path: 'assets/portraits/keep_a.png',
          category: 'portrait',
          format: 'png',
        },
      ],
      [
        { path: 'assets/portraits/keep_a.png', sizeBytes: 120 },
        { path: 'assets/portraits/kept_on_disk_removed.png', sizeBytes: 240 },
        { path: 'assets/portraits/fresh_b.png', sizeBytes: 360 },
      ],
      ['assets/portraits/kept_on_disk_removed.png']
    );

    expect(merged.map((a) => a.path)).toEqual([
      'assets/portraits/keep_a.png',
      'assets/portraits/fresh_b.png',
    ]);

    const mod = createBlankMod();
    mod.ignoredAssetPaths = ['assets/portraits/kept_on_disk_removed.png'];
    const files = serializeModToProjectFiles(mod);
    const parsed = deserializeProjectFilesToMod(files);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.mod.ignoredAssetPaths).toEqual(['assets/portraits/kept_on_disk_removed.png']);
  });

  it('tracks ignoredAssetPaths in editorStore when keeping local asset files on disk', () => {
    const base = createBlankMod();
    base.assets = [
      {
        id: 'asset_sword',
        name: '玄铁剑',
        path: 'assets/models/sword.glb',
        category: 'prop',
        format: 'glb',
      },
      {
        id: 'asset_face',
        name: '侠客立绘',
        path: 'assets/portraits/face.png',
        category: 'portrait',
        format: 'png',
      },
    ];
    useEditorStore.getState().loadProjectIntoEditor(base, {
      backend: 'disk-path',
      projectPath: 'D:\\mods\\demo',
      modId: base.meta.id,
      format: 'directory',
    });

    // Remove while keeping file on disk -> recorded in ignoredAssetPaths
    useEditorStore.getState().removeModelAsset('assets/models/sword.glb', { ignoreOnDisk: true });
    let cur = useEditorStore.getState().mod;
    expect(cur.assets?.map((a) => a.path)).toEqual(['assets/portraits/face.png']);
    expect(cur.ignoredAssetPaths).toEqual(['assets/models/sword.glb']);

    // Re-importing the same path clears it from ignoredAssetPaths
    useEditorStore.getState().registerModelAssets([
      {
        id: 'asset_sword',
        name: '玄铁剑',
        path: 'assets/models/sword.glb',
        category: 'prop',
        format: 'glb',
      },
    ]);
    cur = useEditorStore.getState().mod;
    expect(cur.ignoredAssetPaths).toBeUndefined();
    expect(cur.assets?.some((a) => a.path === 'assets/models/sword.glb')).toBe(true);

    // Deleting disk file too -> not added to ignoredAssetPaths
    useEditorStore.getState().removeModelAsset('assets/portraits/face.png', { ignoreOnDisk: false });
    cur = useEditorStore.getState().mod;
    expect(cur.ignoredAssetPaths).toBeUndefined();
    expect(cur.assets?.map((a) => a.path)).toEqual(['assets/models/sword.glb']);
  });

  it('deleteLocalProject defaults to keeping disk files and only calls /delete-project when deleteDiskFiles is true', async () => {
    installMemoryLocalStorage();
    const fetchCalls: Array<{ url: string; method: string; body?: unknown }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      fetchCalls.push({ url, method, body });
      if (url === '/__jyx3_fs__/info') {
        return new Response(
          JSON.stringify({ available: true, defaultWorkspaceDir: 'D:\\jynew\\jyx3\\local-mods' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const projPath = 'D:\\tmp\\test-mod-keep';
    addRecentLocalProjectPath(projPath);
    saveHiddenLocalProjectPaths([]);

    // 1. Keep local files (explicit false & default safe behavior)
    const keepRes = await deleteLocalProject(
      { backend: 'disk-path', projectPath: projPath, modId: 'test_mod', format: 'directory' },
      { deleteDiskFiles: false }
    );
    expect(keepRes.ok).toBe(true);
    expect(keepRes.deletedDiskFiles).toBe(false);
    expect(fetchCalls.some((c) => c.url === '/__jyx3_fs__/delete-project')).toBe(false);
    expect(listRecentLocalProjectPaths()).not.toContain(projPath);
    expect(listHiddenLocalProjectPaths()).toContain(projPath);

    // Re-opening unhides it automatically
    recordRecentLocalProject(projPath);
    expect(listRecentLocalProjectPaths()).toContain(projPath);
    expect(listHiddenLocalProjectPaths()).not.toContain(projPath);

    // 2. Delete local disk files (explicit true)
    const delRes = await deleteLocalProject(
      { backend: 'disk-path', projectPath: projPath, modId: 'test_mod', format: 'directory' },
      { deleteDiskFiles: true }
    );
    expect(delRes.ok).toBe(true);
    expect(delRes.deletedDiskFiles).toBe(true);
    expect(fetchCalls.some((c) => c.url === '/__jyx3_fs__/delete-project')).toBe(true);
    expect(listRecentLocalProjectPaths()).not.toContain(projPath);
    expect(listHiddenLocalProjectPaths()).not.toContain(projPath);
  });

  it('deleteLocalProjectAsset keeps disk asset unless deleteDiskFiles is true', async () => {
    installMemoryLocalStorage();
    const fetchCalls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchCalls.push(url);
      if (url === '/__jyx3_fs__/info') {
        return new Response(
          JSON.stringify({ available: true, defaultWorkspaceDir: 'D:\\jynew\\jyx3\\local-mods' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const binding = {
      backend: 'disk-path' as const,
      projectPath: 'D:\\tmp\\asset-mod',
      modId: 'asset_mod',
      format: 'directory' as const,
    };

    const keepRes = await deleteLocalProjectAsset(
      binding,
      'asset_mod',
      'assets/portraits/keep.png',
      { deleteDiskFiles: false }
    );
    expect(keepRes.ok).toBe(true);
    expect(keepRes.deletedDiskFiles).toBe(false);
    expect(fetchCalls).not.toContain('/__jyx3_fs__/delete-asset');

    const delRes = await deleteLocalProjectAsset(
      binding,
      'asset_mod',
      'assets/portraits/drop.png',
      { deleteDiskFiles: true }
    );
    expect(delRes.ok).toBe(true);
    expect(delRes.deletedDiskFiles).toBe(true);
    expect(fetchCalls).toContain('/__jyx3_fs__/delete-asset');
  });

  it('formats asset local display paths and detects disk backing cleanly', () => {
    expect(hasLocalDiskFilesForAsset(null)).toBe(false);
    expect(
      hasLocalDiskFilesForAsset({ backend: 'browser-idb', modId: 'm1', format: 'storage' })
    ).toBe(false);
    expect(
      hasLocalDiskFilesForAsset({
        backend: 'disk-path',
        projectPath: 'D:\\mods\\demo',
        modId: 'm1',
        format: 'directory',
      })
    ).toBe(true);
    expect(
      formatLocalAssetDisplayPath(
        {
          backend: 'disk-path',
          projectPath: 'D:\\mods\\demo\\',
          modId: 'm1',
          format: 'directory',
        },
        'assets/models/sword.glb'
      )
    ).toBe('D:\\mods\\demo\\assets\\models\\sword.glb');
    expect(
      formatLocalAssetDisplayPath(
        {
          backend: 'fs-handle',
          handleKey: 'h1',
          dirName: 'jynew_mod',
          modId: 'm2',
          format: 'directory',
        },
        'assets/portraits/hero.png'
      )
    ).toBe('jynew_mod/assets/portraits/hero.png');
  });

  it('allows local project deletion only for local and local-dir store sources', () => {
    expect(canDeleteStoreMod({ sourceKind: 'local' })).toBe(true);
    expect(canDeleteStoreMod({ sourceKind: 'local-dir' })).toBe(true);
    expect(canDeleteStoreMod({ sourceKind: 'builtin' })).toBe(false);
    expect(canDeleteStoreMod({ sourceKind: 'remote' })).toBe(false);
    expect(canDeleteStoreMod({ sourceKind: 'inline-json' })).toBe(false);
    expect(canDeleteStoreMod({ sourceKind: 'steam-workshop' })).toBe(false);
  });
});
